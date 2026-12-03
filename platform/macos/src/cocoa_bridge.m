/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * cocoa_bridge.m — the thin Objective-C/Cocoa layer for volvelle-host
 * (docs/platform_macos.md stage 3: cocoa_bridge.m).
 *
 * Deliberately not an NSApplicationDelegate: SDL owns NSApp's delegate.
 * Document and URL opens arrive as Apple events, which the Apple Event
 * Manager dispatches while SDL pumps the runloop; we register handlers
 * for kAEOpenDocuments and kAEGetURL and queue them for the host loop.
 */
#import <Cocoa/Cocoa.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <errno.h>

#include "cocoa_bridge.h"

/* --- pending-open queue (short; drained by the host loop) --------------- */

#define Q_CAP 8

static NSLock *q_lock;
static char q_rom[Q_CAP][1024];
static char q_uri[Q_CAP][1024];
static int q_n;

static void
q_push(const char *rom, const char *uri)
{
	[q_lock lock];
	if(q_n < Q_CAP) {
		if(rom) snprintf(q_rom[q_n], sizeof q_rom[0], "%s", rom);
		else q_rom[q_n][0] = 0;
		if(uri) snprintf(q_uri[q_n], sizeof q_uri[0], "%s", uri);
		else q_uri[q_n][0] = 0;
		q_n++;
	} else
		fprintf(stderr, "volvelle-host: open queue full; dropped %s\n", rom ? rom : uri);
	[q_lock unlock];
}

int
cocoa_pending(char *out, size_t cap, char *out2, size_t cap2)
{
	int have = 0;
	[q_lock lock];
	if(q_n > 0) {
		snprintf(out, cap, "%s", q_rom[0]);
		snprintf(out2, cap2, "%s", q_uri[0]);
		for(int i = 1; i < q_n; i++) {
			snprintf(q_rom[i - 1], sizeof q_rom[0], "%s", q_rom[i]);
			snprintf(q_uri[i - 1], sizeof q_uri[0], "%s", q_uri[i]);
		}
		q_n--;
		have = 1;
	}
	[q_lock unlock];
	return have;
}

/* --- Apple event handlers ----------------------------------------------- */

@interface OCBridgeHandler : NSObject
+ (OCBridgeHandler *)sharedHandler;
- (void)openDocument:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply;
- (void)getURL:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply;
@end

@implementation OCBridgeHandler
+ (OCBridgeHandler *)sharedHandler {
	static OCBridgeHandler *h;
	static dispatch_once_t once;
	dispatch_once(&once, ^{ h = [OCBridgeHandler new]; });
	return h;
}
- (void)openDocument:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply {
	(void)reply;
	NSAppleEventDescriptor *docs = [event descriptorForKeyword:keyDirectObject];
	for(NSUInteger i = 1; i <= (NSUInteger)[docs numberOfItems]; i++) {
		NSString *p = [[docs descriptorAtIndex:i] stringValue];
		if([p hasPrefix:@"file:"]) {
			NSURL *u = [NSURL URLWithString:p];
			if(u && u.path) p = u.path;
		}
		if(p) q_push(p.fileSystemRepresentation, NULL);
	}
}
- (void)getURL:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply {
	(void)reply;
	NSString *u = [[event descriptorForKeyword:keyDirectObject] stringValue];
	if(u) q_push(NULL, u.UTF8String);
}
@end

int
cocoa_init(void)
{
	static int installed;
	OCBridgeHandler *h;
	if(installed) return 1;
	installed = 1;
	q_lock = [NSLock new];
	h = [OCBridgeHandler sharedHandler];
	[[NSAppleEventManager sharedAppleEventManager]
		setEventHandler:h
		andSelector:@selector(openDocument:withReplyEvent:)
		forEventClass:kCoreEventClass
		andEventID:kAEOpenDocuments];
	[[NSAppleEventManager sharedAppleEventManager]
		setEventHandler:h
		andSelector:@selector(getURL:withReplyEvent:)
		forEventClass:kInternetEventClass
		andEventID:kAEGetURL];
	return 1;
}

void
cocoa_set_hidden(int hidden)
{
	if(!hidden) return;
	/* stay out of the user's way: no Dock icon, no focus grab, and the
	   hidden window never appears */
	[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
}

/* --- appearance -> HIG theme --------------------------------------------- */

/* lib/theme.tal HIG palettes: day f0a4 f0a4 f0a4, night 0f5c 0f5c 0f5c;
   .theme is six raw bytes (three big-endian shorts) (app.md §5.1). */
static const unsigned char theme_day[6] = {0xf0, 0xa4, 0xf0, 0xa4, 0xf0, 0xa4};
static const unsigned char theme_night[6] = {0x0f, 0x5c, 0x0f, 0x5c, 0x0f, 0x5c};

void
cocoa_appearance(char *out, size_t cap)
{
	NSString *style = [[NSUserDefaults standardUserDefaults] stringForKey:@"AppleInterfaceStyle"];
	snprintf(out, cap, "%s", (style && [style isEqualToString:@"Dark"]) ? "night" : "day");
}

void
cocoa_write_theme(const char *cwd, int *owns)
{
	char appearance[8];
	char path[1024];
	const unsigned char *bytes;
	FILE *f;
	struct stat st;
	cocoa_appearance(appearance, sizeof appearance);
	snprintf(path, sizeof path, "%s/.theme", cwd);
	if(stat(path, &st) == 0 && !*owns) return; /* user owns it */
	bytes = !strcmp(appearance, "night") ? theme_night : theme_day;
	f = fopen(path, "wb");
	if(!f) return;
	fwrite(bytes, 1, 6, f);
	fclose(f);
	*owns = 1;
}

/* --- .snarf <-> NSPasteboard --------------------------------------------- */

static NSPasteboard *
snarf_pasteboard(void)
{
	const char *name = getenv("VOLVELLE_PASTEBOARD_NAME");
	NSString *n = name ? [NSString stringWithUTF8String:name] : NSPasteboardNameGeneral;
	return [NSPasteboard pasteboardWithName:n];
}

int
cocoa_snarf_push(const char *path)
{
	NSPasteboard *pb;
	NSString *content;
	FILE *f;
	char buf[0x8000];
	size_t n;
	struct stat st;
	static size_t last_size;
	static long last_mtime;
	int sr = stat(path, &st);
	if(sr != 0) {
		last_size = (size_t)-1;
		return 0;
	}
	if((size_t)st.st_size == last_size && (long)st.st_mtime == last_mtime) return 0;
	last_size = (size_t)st.st_size, last_mtime = (long)st.st_mtime;
	f = fopen(path, "rb");
	if(!f) return 0;
	n = fread(buf, 1, sizeof buf - 1, f);
	fclose(f);
	buf[n] = 0;
	pb = snarf_pasteboard();
	content = [[NSString alloc] initWithBytes:buf length:n encoding:NSUTF8StringEncoding];
	if(!content) return 0;
	[pb clearContents];
	[pb setString:content forType:NSPasteboardTypeString];
	return 1;
}

int
cocoa_snarf_pull(const char *path)
{
	NSPasteboard *pb;
	NSString *content;
	static NSInteger last_change;
	pb = snarf_pasteboard();
	if(pb.changeCount == last_change) return 0;
	last_change = pb.changeCount;
	content = [pb stringForType:NSPasteboardTypeString];
	if(!content) return 0;
	{
		FILE *f = fopen(path, "wb");
		NSData *d;
		if(!f) return 0;
		d = [content dataUsingEncoding:NSUTF8StringEncoding];
		fwrite(d.bytes, 1, d.length, f);
		fclose(f);
	}
	return 1;
}

/* --- data root ------------------------------------------------------------ */

int
cocoa_data_root(char *out, size_t cap)
{
	const char *env = getenv("VOLVELLE_DATA_ROOT");
	if(env) {
		snprintf(out, cap, "%s", env);
		return 1;
	}
	NSString *support = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
	if(!support) return 0;
	snprintf(out, cap, "%s/Volvelle", support.fileSystemRepresentation);
	return 1;
}

/* "Install to Volvelle" action for ROMs opened from outside the app tree
   (docs/platform_macos.md): 1 = install a copy into the app tree, 0 = just
   run it. VOLVELLE_INSTALL=auto (tests) skips the prompt. */
int
cocoa_prompt_install(const char *rom_path)
{
	const char *mode = getenv("VOLVELLE_INSTALL");
	if(mode && !strcmp(mode, "auto")) return 1;
	if(mode && !strcmp(mode, "never")) return 0;
	@autoreleasepool {
		NSAlert *a = [NSAlert new];
		const char *base = strrchr(rom_path, '/') ? strrchr(rom_path, '/') + 1 : rom_path;
		a.messageText = [NSString stringWithFormat:@"Install \u201c%s\u201d to Volvelle?", base];
		a.informativeText = @"A copy is added to the launcher. The ROM runs either way \u2014 ROMs are ordinary files.";
		[a addButtonWithTitle:@"Install and run"];
		[a addButtonWithTitle:@"Just run"];
		return [a runModal] == NSAlertFirstButtonReturn ? 1 : 0;
	}
}
