/* SPDX-License-Identifier: EUPL-1.2 */
/* Notifications & alerting, macOS host slice — see notify.h. */
#include "notify.h"

#include <dirent.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#define NOTIFY_MAX 2048

static void
mkdirs(const char *path)
{
	char tmp[1200];
	char *p;
	snprintf(tmp, sizeof tmp, "%s", path);
	for(p = tmp + 1; *p; p++) {
		if(*p == '/') {
			*p = 0;
			mkdir(tmp, 0755);
			*p = '/';
		}
	}
	mkdir(tmp, 0755);
}

static const char *level_names[] = { "info", "warn", "error" };

static long
now_unix(void)
{
	struct timeval tv;
	gettimeofday(&tv, NULL);
	return tv.tv_sec;
}

static long long
now_ms(void)
{
	struct timeval tv;
	gettimeofday(&tv, NULL);
	return (long long)tv.tv_sec * 1000 + tv.tv_usec / 1000;
}

int
notify_emit(const char *appRoot, int level, const char *source,
    const char *title, const char *action)
{
	char dir[1200], tmp[1400], path[1400], id[80];
	static unsigned long seq; /* unique per emit: Maildir ids must not collide */
	long long ms = now_ms();
	struct tm tm;
	time_t s = (time_t)(ms / 1000);
	FILE *f;
	if(level < NOTIFY_LEVEL_INFO || level > NOTIFY_LEVEL_ERROR) return 0;
	if(!source || !source[0] || !title || !title[0]) return 0;
	localtime_r(&s, &tm);
	snprintf(id, sizeof id, "%04d%02d%02d-%06lld.%03lld.%03lu",
	    tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday,
	    (long long)(ms % 86400000) / 1000, (long long)(ms % 1000), seq++ % 1000);
	snprintf(dir, sizeof dir, "%s/notify", appRoot);
	mkdirs(dir);
	snprintf(tmp, sizeof tmp, "%s/tmp", dir);
	mkdirs(tmp);
	snprintf(path, sizeof path, "%s/new", dir);
	mkdirs(path);
	snprintf(tmp, sizeof tmp, "%s/tmp/%s", dir, id);
	f = fopen(tmp, "w");
	if(!f) return 0;
	/* flat key: value headers, blank line, body, --end-- (§2); the
	   title is one line and ASCII-sanitized for strip rendering */
	fprintf(f, "schema: platform/notify\nid: %s\nlevel: %s\nsource: ", id,
	    level_names[level]);
	for(const char *p = source; *p; p++) fputc((*p >= 32 && *p < 127) ? *p : '_', f);
	fprintf(f, "\nts: %04d-%02d-%02dT%02d:%02d:%02dZ\ntitle: ",
	    tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday,
	    tm.tm_hour, tm.tm_min, tm.tm_sec);
	for(const char *p = title; *p; p++) fputc((*p >= 32 && *p < 127) ? *p : '_', f);
	fputc('\n', f);
	if(action && action[0]) fprintf(f, "action: %s\n", action);
	fprintf(f, "\n%s\n--end--\n", title);
	if(fclose(f) != 0) {
		remove(tmp);
		return 0;
	}
	snprintf(path, sizeof path, "%s/new/%s", dir, id);
	if(rename(tmp, path) != 0) {
		remove(tmp);
		return 0;
	}
	return 1;
}

static int
count_new(const char *dir)
{
	DIR *d = opendir(dir);
	struct dirent *de;
	int n = 0;
	if(!d) return 0;
	while((de = readdir(d)))
		if(de->d_name[0] != '.') n++;
	closedir(d);
	return n;
}

/* sys/state/last_note (SPEC §2.3): the newest notification's title,
 * for the lock bulletin. Scans every app Maildir (new + cur — a just-
 * consumed note is still the newest) and picks the newest file by
 * mtime; writes `title:<text>` in the sys/ no-space form. Absent when
 * no notification exists (clock honesty: omitted, never faked). */
static void
notify_last_note(const char *sysDir, const char *appsDir)
{
	char path[1300], newest[1300], line[512], title[512], best_name[128];
	DIR *d;
	struct dirent *de;
	best_name[0] = 0;
	const char *apps[2] = { appsDir, NULL };
	(void)apps;
	newest[0] = 0;
	d = opendir(appsDir);
	if(d) {
		while((de = readdir(d))) {
			if(de->d_name[0] == '.') continue;
			for(int pass = 0; pass < 2; pass++) {
				/* the maildir's own dirent: sharing `de` would clobber the
				   outer loop's entry (readdir's end-of-stream returns NULL
				   and the next pass would dereference it) */
				struct dirent *mde;
				struct stat st;
				snprintf(path, sizeof path, "%s/%s/notify/%s", appsDir, de->d_name,
					pass == 0 ? "new" : "cur");
				DIR *md = opendir(path);
				if(!md) continue;
				while((mde = readdir(md))) {
					char fp[1400];
					if(mde->d_name[0] == '.') continue;
					/* the notification id embeds its timestamp
					   (YYYYMMDD-HHMMSS.mmm.seq) so the name order IS the
					   chronology — deterministic where second-resolution
					   mtimes tie */
					if(strcmp(mde->d_name, best_name) > 0) {
						snprintf(best_name, sizeof best_name, "%s", mde->d_name);
						snprintf(newest, sizeof newest, "%s/%s", path, mde->d_name);
					}
				}
				closedir(md);
			}
		}
		closedir(d);
	}
	/* materialize sys/state/ and write or clear the note */
	snprintf(path, sizeof path, "%s/state", sysDir);
	mkdirs(path);
	snprintf(path, sizeof path, "%s/state/last_note", sysDir);
	if(newest[0] == 0) {
		remove(path);
		return;
	}
	FILE *f = fopen(newest, "rb");
	if(!f) return;
	title[0] = 0;
	while(fgets(line, sizeof line, f)) {
		if(strncmp(line, "title:", 6) == 0) {
			char *p = line + 6;
			while(*p == ' ') p++;
			size_t n = strlen(p);
			while(n && (p[n-1] == '\n' || p[n-1] == '\r')) p[--n] = 0;
			snprintf(title, sizeof title, "%s", p);
			break;
		}
		if(line[0] == '\n') break; /* headers end */
	}
	fclose(f);
	if(getenv("VOLVELLE_DEBUG"))
		fprintf(stderr, "[last-note] newest=%s title=[%s]\n", newest, title);
	if(!title[0]) {
		remove(path);
		return;
	}
	f = fopen(path, "w");
	if(!f) return;
	fprintf(f, "title:%s\n", title);
	fclose(f);
}

int
notify_stat_update(const char *sysDir, const char *appsDir)
{
	char path[1300];
	DIR *d;
	struct dirent *de;
	int total = 0;
	d = opendir(appsDir);
	if(d) {
		while((de = readdir(d))) {
			if(de->d_name[0] == '.') continue;
			snprintf(path, sizeof path, "%s/%s/notify/new", appsDir, de->d_name);
			total += count_new(path);
		}
		closedir(d);
	}
	snprintf(path, sizeof path, "%s/notify", sysDir);
	mkdirs(path);
	if(getenv("VOLVELLE_DEBUG"))
		fprintf(stderr, "[notify-stat] sys=%s apps=%s total=%d\n", sysDir, appsDir, total);
	snprintf(path, sizeof path, "%s/notify/stat", sysDir);
	{
		FILE *f = fopen(path, "w");
		if(!f) return -1;
		fprintf(f, "unread: %d\n", total);
		fclose(f);
	}
	notify_last_note(sysDir, appsDir);
	return total;
}

int
alert_mode(const char *sysDir)
{
	char path[1200];
	FILE *f;
	char line[64];
	int mode = ALERT_NORMAL;
	snprintf(path, sizeof path, "%s/alert", sysDir);
	f = fopen(path, "r");
	if(f) {
		if(fgets(line, sizeof line, f)) {
			if(strstr(line, "silent")) mode = ALERT_SILENT;
			else if(strstr(line, "watch")) mode = ALERT_WATCH;
		}
		fclose(f);
		return mode;
	}
	/* materialize the default */
	mkdirs(sysDir);
	f = fopen(path, "w");
	if(f) {
		fprintf(f, "mode: normal\n");
		fclose(f);
	}
	return mode;
}

/* rate limit: one grant per window (§4's abuse limits, indicative) */
static long buzz_window_ms = 5000;

void
buzz_set_window_ms(long ms)
{
	buzz_window_ms = ms;
}

/* Consumes the ROM-written buzz control file at an explicit path (per-
 * ROM instances, §2.2/SD22): the message file is caller-supplied, the
 * alert mode stays the host-global shared state (§5). Returns the
 * cadence (-1 no message; BUZZ_NONE when gated). */
/* The buzz actuator core (§6): consumes the message file at @path,
 * gated by the alert mode in @modeDir. Returns the cadence (-1 no
 * message; BUZZ_NONE when gated). */
static int
buzz_consume_at(const char *path, const char *modeDir)
{
	char line[64];
	FILE *f;
	int cadence = -1;
	int mode;
	static long long last_grant_ms;
	f = fopen(path, "r");
	if(!f) return -1;
	if(!fgets(line, sizeof line, f)) line[0] = 0;
	fclose(f);
	/* an empty file is not a request: the mount's pre-created empty
	   control file (and a ROM's open-before-write) must survive */
	if(!line[0]) return -1;
	unlink(path);
	if(strstr(line, "chime")) cadence = BUZZ_CHIME;
	else if(strstr(line, "urgent")) cadence = BUZZ_URGENT;
	else if(strstr(line, "alarm")) cadence = BUZZ_ALARM;
	if(cadence < 0) return BUZZ_NONE;
	mode = alert_mode(modeDir);
	if(mode == ALERT_SILENT) return BUZZ_NONE;
	/* watch suppresses standard triggers; only urgent/alarm pass (§5) */
	if(mode == ALERT_WATCH && cadence == BUZZ_CHIME) return BUZZ_NONE;
	/* rate limit: demote storm requests to visual-only silence */
	if(buzz_window_ms && now_ms() - last_grant_ms < buzz_window_ms) return BUZZ_NONE;
	last_grant_ms = now_ms();
	return cadence;
}

/* Per-ROM instance form (§2.2/SD22): an explicit buzz-file path with
 * the host-global alert mode. */
int
buzz_consume_path(const char *buzzPath)
{
	return buzz_consume_at(buzzPath, "sys");
}

int
buzz_consume(const char *sysDir)
{
	char path[1200];
	snprintf(path, sizeof path, "%s/buzz", sysDir);
	return buzz_consume_at(path, sysDir);
}

int
notify_pulse_frames(int cadence)
{
	switch(cadence) {
	case BUZZ_CHIME: return 8;   /* ~133 ms at 60 fps */
	case BUZZ_URGENT: return 16; /* the double-chirp count */
	case BUZZ_ALARM: return 36;  /* the triple-pulse count */
	default: return 0;
	}
}
