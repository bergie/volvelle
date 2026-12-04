/* SPDX-License-Identifier: EUPL-1.2 */
/*
 * cocoa_bridge.m — the thin Objective-C/Cocoa layer for volvelle-host
 * (docs/platform_macos.md stage 3: cocoa_bridge.m).
 *
 * Not an NSApplicationDelegate by itself: SDL owns NSApp's delegate, and
 * Cocoa's internal Apple-event handler dispatches document/URL opens to
 * it. SDL handles document opens (surfaced as SDL_DROPFILE) but swallows
 * volvelle:// URLs, so after SDL_Init we install a forwarding delegate
 * that intercepts the open events and hands everything else to SDL's.
 */
#import <Cocoa/Cocoa.h>

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>

#include "cocoa_bridge.h"

/* --- pending-open queue (short; drained by the host loop) ---------------- */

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

void
cocoa_queue_rom(const char *rom_path)
{
	q_push(rom_path, NULL);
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

/* --- forwarding delegate -------------------------------------------------- */

@interface VolvelleForwardDelegate : NSObject
@property(strong) id previous;
@end

@implementation VolvelleForwardDelegate
- (void)route:(NSArray<NSURL *> *)urls
{
	for(NSURL *u in urls) {
		if(u.fileURL && u.path)
			q_push(u.path.fileSystemRepresentation, NULL);
		else if(u.scheme && [u.scheme caseInsensitiveCompare:@"volvelle"] == NSOrderedSame)
			q_push(NULL, u.absoluteString.UTF8String);
	}
}
- (void)application:(NSApplication *)app openURLs:(NSArray<NSURL *> *)urls
{
	(void)app;
	[self route:urls];
}
- (void)application:(NSApplication *)app openFiles:(NSArray<NSString *> *)files
{
	(void)app;
	NSMutableArray<NSURL *> *urls = [NSMutableArray new];
	for(NSString *f in files)
		[urls addObject:[NSURL fileURLWithPath:f]];
	[self route:urls];
}
- (BOOL)application:(NSApplication *)app openFile:(NSString *)filename
{
	(void)app;
	[self route:@[[NSURL fileURLWithPath:filename]]];
	return YES;
}
- (NSMethodSignature *)methodSignatureForSelector:(SEL)sel
{
	NSMethodSignature *s = [super methodSignatureForSelector:sel];
	if(!s && self.previous) s = [(id)self.previous methodSignatureForSelector:sel];
	return s;
}
- (void)forwardInvocation:(NSInvocation *)inv
{
	if(self.previous && [(id)self.previous respondsToSelector:inv.selector])
		[inv invokeWithTarget:self.previous];
}
- (BOOL)respondsToSelector:(SEL)sel
{
	return [super respondsToSelector:sel] || (self.previous && [(id)self.previous respondsToSelector:sel]);
}
@end

@interface OCURLHandler : NSObject
+ (OCURLHandler *)sharedHandler;
- (void)getURL:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply;
@end

@implementation OCURLHandler
+ (OCURLHandler *)sharedHandler {
	static OCURLHandler *h;
	static dispatch_once_t once;
	dispatch_once(&once, ^{ h = [OCURLHandler new]; });
	return h;
}
- (void)getURL:(NSAppleEventDescriptor *)event withReplyEvent:(NSAppleEventDescriptor *)reply
{
	(void)reply;
	NSString *u = [[event descriptorForKeyword:keyDirectObject] stringValue];
	if(u) q_push(NULL, u.UTF8String);
}
@end

int
cocoa_init(void)
{
	static int installed;
	if(installed) return 1;
	installed = 1;
	q_lock = [NSLock new];
	/* claim the volvelle:// scheme: without a default handler LS drops
	   URL opens silently; custom schemes accept the claim without a prompt */
	LSSetDefaultHandlerForURLScheme((CFStringRef)@"volvelle", (CFStringRef)@"org.volvelle.Shell");
	return 1;
}

void
cocoa_install_delegate(void)
{
	static int installed;
	if(installed || !NSApp) return;
	installed = 1;
	/* SDL registers kAEOpenDocuments itself (surfaced as SDL_DROPFILE);
	   nobody claims kAEGetURL, and registering before SDL_Init gets
	   clobbered when NSApp installs its own internal Apple-event
	   handlers — so claim it here, after SDL_Init but before the runloop
	   pumps (launch-time deep links are caught too). This does NOT need
	   the app delegate — NSAppleEventManager is independent. */
	[[NSAppleEventManager sharedAppleEventManager]
		setEventHandler:OCURLHandler.sharedHandler
		andSelector:@selector(getURL:withReplyEvent:)
		forEventClass:kInternetEventClass
		andEventID:kAEGetURL];
	/* forward openFile/openURLs delegate callbacks too — only if SDL
	   set a delegate for us to chain onto */
	{
		id prev = NSApp.delegate;
		if(prev) {
			VolvelleForwardDelegate *d = [VolvelleForwardDelegate new];
			d.previous = prev;
			[NSApp setDelegate:(id<NSApplicationDelegate>)d];
		}
	}
}

void
cocoa_reinstall_url_handler(void)
{
	[[NSAppleEventManager sharedAppleEventManager]
		setEventHandler:OCURLHandler.sharedHandler
		andSelector:@selector(getURL:withReplyEvent:)
		forEventClass:kInternetEventClass
		andEventID:kAEGetURL];
}

static int hiddenMode;

static void
hideWindows(void)
{
	for (NSWindow *w in [NSApp windows]) {
		if (w.isVisible) {
			[w orderOut:NSApp];
		}
	}
}

void
cocoa_pump_apple_events(void)
{
	/* drain the Apple event queue: the run loop dispatches queued Apple
	   events through NSAppleEventManager; SDL3's event pump doesn't */
	[[NSRunLoop currentRunLoop] runMode:NSDefaultRunLoopMode
		beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.001]];
	/* Launch Services activation (open volvelle://... in tests) makes the
	   accessory app active — which steals the user's keyboard focus — and
	   orders windows front. Give focus back and put windows away. */
	if (hiddenMode) {
		hideWindows();
		if ([NSApp isActive]) {
			[NSApp hide:NSApp];
		}
	}
}

void
cocoa_set_hidden(int hidden)
{
	if(!hidden) return;
	/* stay out of the user's way: no Dock icon, no focus grab, and the
	   hidden window never appears — accessory policy alone still lets
	   Launch Services activation order windows front, so also order
	   them out and keep them out on every pump */
	hiddenMode = 1;
	[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
	hideWindows();
}

/* --- appearance -> HIG theme ---------------------------------------------- */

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

/* --- .snarf <-> NSPasteboard ---------------------------------------------- */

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
	if(stat(path, &st) != 0) {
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

/* --- Dock icon ------------------------------------------------------------ */

void
cocoa_set_dock_icon(const char *icns_path)
{
	@autoreleasepool {
		NSImage *img;
		if(!icns_path) return;
		img = [[NSImage alloc] initWithContentsOfFile:[NSString stringWithUTF8String:icns_path]];
		if(!img) return;
		if([NSApp respondsToSelector:@selector(setApplicationIconImage:)])
			[NSApp setApplicationIconImage:img];
	}
}
