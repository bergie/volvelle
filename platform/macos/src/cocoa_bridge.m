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
static int q_install[Q_CAP];
static int q_n;

static void
q_push(const char *rom, const char *uri, int install)
{
	[q_lock lock];
	if(q_n < Q_CAP) {
		if(rom) snprintf(q_rom[q_n], sizeof q_rom[0], "%s", rom);
		else q_rom[q_n][0] = 0;
		if(uri) snprintf(q_uri[q_n], sizeof q_uri[0], "%s", uri);
		else q_uri[q_n][0] = 0;
		q_install[q_n] = install;
		q_n++;
	} else
		fprintf(stderr, "volvelle-host: open queue full; dropped %s\n", rom ? rom : uri);
	[q_lock unlock];
}

void
cocoa_queue_rom(const char *rom_path)
{
	q_push(rom_path, NULL, 0);
}

/* A ROM dropped onto the window installs into the app tree, then runs
   (docs/platform_macos.md): double-click and icon drops run in place, but
   an explicit drop into the window is an install gesture. */
void
cocoa_queue_rom_install(const char *rom_path)
{
	q_push(rom_path, NULL, 1);
}

int
cocoa_pending(char *out, size_t cap, char *out2, size_t cap2, int *install)
{
	int have = 0;
	[q_lock lock];
	if(q_n > 0) {
		snprintf(out, cap, "%s", q_rom[0]);
		snprintf(out2, cap2, "%s", q_uri[0]);
		if(install) *install = q_install[0];
		for(int i = 1; i < q_n; i++) {
			snprintf(q_rom[i - 1], sizeof q_rom[0], "%s", q_rom[i]);
			snprintf(q_uri[i - 1], sizeof q_uri[0], "%s", q_uri[i]);
			q_install[i - 1] = q_install[i];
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
			q_push(u.path.fileSystemRepresentation, NULL, 0);
		else if(u.scheme && [u.scheme caseInsensitiveCompare:@"volvelle"] == NSOrderedSame)
			q_push(NULL, u.absoluteString.UTF8String, 0);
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
	if(getenv("VOLVELLE_DEBUG"))
		fprintf(stderr, "[url] GetURL event received: %s\n", u ? u.UTF8String : "(nil)");
	if(u) q_push(NULL, u.UTF8String, 0);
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

/* The gated bridge (SPEC.md §8.4): the host never materializes
   clipboard content into ROM-visible files and never pushes on file
   change alone — the clipboard module's chord grants decide, and the
   core's bridge callbacks carry the content. These accessors are the
   pasteboard surface the callbacks use. */
size_t
cocoa_clipboard_get(char *out, size_t cap)
{
	NSPasteboard *pb;
	NSString *content;
	NSData *d;
	size_t n;
	pb = snarf_pasteboard();
	content = [pb stringForType:NSPasteboardTypeString];
	if(!content) return 0;
	d = [content dataUsingEncoding:NSUTF8StringEncoding];
	if(!d || d.length == 0) return 0;
	n = d.length < cap ? (size_t)d.length : cap;
	memcpy(out, d.bytes, n);
	return n;
}

void
cocoa_clipboard_set(const char *buf, size_t len)
{
	NSPasteboard *pb;
	NSString *content;
	if(!buf || len == 0) return;
	pb = snarf_pasteboard();
	content = [[NSString alloc] initWithBytes:buf length:len encoding:NSUTF8StringEncoding];
	if(!content) return;
	[pb clearContents];
	[pb setString:content forType:NSPasteboardTypeString];
}

int
cocoa_snarf_pull(const char *path)
{
	NSPasteboard *pb;
	NSString *content;
	static NSInteger last_change;
	pb = snarf_pasteboard();
	(void)path;
	/* the pull side is gesture-gated (§8.4): the host never
	   materializes clipboard content into ROM-visible files — the core
	   bridge serves the session. The changeCount sampling stays for the
	   bridge's own awareness; nothing is written to the ROM tree. */
	if(pb.changeCount == last_change) return 0;
	last_change = pb.changeCount;
	content = [pb stringForType:NSPasteboardTypeString];
	return content != nil;
}

/* --- data root ------------------------------------------------------------ */

int
cocoa_data_root(char *out, size_t cap)
{
	const char *env = getenv("VOLVELLE_ROOT");
	if(env) {
		snprintf(out, cap, "%s", env);
		return 1;
	}
	NSString *support = NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
	if(!support) return 0;
	snprintf(out, cap, "%s/Volvelle", support.fileSystemRepresentation);
	return 1;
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

/* --- manifest-driven menu bar (docs/hig.md §8.1) --------------------------- */

#include "rom_meta.h"
#include "manifest.h"

@class VolvelleMenuTarget;
static VolvelleMenuTarget *menuTarget;
static unsigned char menuIcon[144]; /* the ROM's 24×24 2bpp icon (tag 0x83) */
static int menuIconLen;
static unsigned int menuPalette[4]; /* the ROM's live palette, 0xffRRGGBB */

static NSImage *
menuIconImage(void)
{
	if(menuIconLen != 144) return nil;
	const int scale = 3, size = 24 * scale;
	NSBitmapImageRep *rep = [[NSBitmapImageRep alloc]
	    initWithBitmapDataPlanes:0 pixelsWide:size pixelsHigh:size
	    bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO
	    colorSpaceName:NSCalibratedRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
	unsigned char *px = [rep bitmapData];
	for(int ty = 0; ty < 3; ty++) for(int tx = 0; tx < 3; tx++) {
		const unsigned char *tile = menuIcon + (ty * 3 + tx) * 16;
		for(int r = 0; r < 8; r++) {
			const unsigned char c1 = tile[r], c2 = tile[8 + r];
			for(int x = 0; x < 8; x++) {
				const int bit = 7 - x;
				const int v = ((c2 >> bit) & 1) << 1 | ((c1 >> bit) & 1);
				if(v == 0) continue; /* background: let the window show */
				const unsigned int argb = menuPalette[v & 3];
				const unsigned char cr = (argb >> 16) & 0xff,
				    cg = (argb >> 8) & 0xff, cb = argb & 0xff;
				const int py = (ty * 8 + r) * scale, pxx = (tx * 8 + x) * scale;
				for(int sy = 0; sy < scale; sy++) for(int sx = 0; sx < scale; sx++) {
					unsigned char *p = px + ((size_t)(py + sy) * size + (pxx + sx)) * 4;
					p[0] = cr, p[1] = cg, p[2] = cb, p[3] = 0xff;
				}
			}
		}
	}
	NSImage *img = [[NSImage alloc] initWithSize:NSMakeSize(size, size)];
	[img addRepresentation:rep];
	return img;
}

static cocoa_menu_invoke_fn menuInvoke;
static void *menuInvokeCtx;
static NSString *menuTitle;
static NSString *menuCredits;
static NSString *menuVersion;

@interface MenuEntry : NSObject {
@public
	unsigned int routine;
	unsigned char mod;
	unsigned char key;
	NSString *label;
}
@end
@implementation MenuEntry
- (void)invokeRoutine:(id)sender
{
	(void)sender;
	if(!menuInvoke) return;
	menuInvoke(menuInvokeCtx, routine);
}
@end

@interface VolvelleMenuTarget : NSObject
@end
@implementation VolvelleMenuTarget
- (void)aboutVolvelle:(id)sender
{
	(void)sender;
	NSString *title = menuTitle ?: @"Volvelle";
	NSString *version = menuVersion ?: @"";
	NSString *credits = menuCredits ?: @"";

	NSMutableAttributedString *text = [[NSMutableAttributedString alloc] init];
	[text appendAttributedString:[[NSAttributedString alloc]
	    initWithString:[NSString stringWithFormat:@"%@\n", title]
	    attributes:@{ NSFontAttributeName: [NSFont boldSystemFontOfSize:16],
	                  NSForegroundColorAttributeName: [NSColor labelColor] }]];
	if(version.length) {
		[text appendAttributedString:[[NSAttributedString alloc]
		    initWithString:[NSString stringWithFormat:@"%@\n\n", version]
		    attributes:@{ NSFontAttributeName: [NSFont systemFontOfSize:11],
		                  NSForegroundColorAttributeName: [NSColor secondaryLabelColor] }]];
	}
	if(credits.length) {
		[text appendAttributedString:[[NSAttributedString alloc]
		    initWithString:credits
		    attributes:@{ NSFontAttributeName: [NSFont systemFontOfSize:11],
		                  NSForegroundColorAttributeName: [NSColor secondaryLabelColor] }]];
	}

	NSTextView *tv = [[NSTextView alloc] initWithFrame:NSMakeRect(0, 0, 260, 10)];
	[tv setEditable:NO];
	[tv setDrawsBackground:NO];
	[tv textStorage].attributedString = text;
	[tv sizeToFit];

	NSImage *icon = menuIconImage();
	NSView *content;
	if(icon) {
		NSImageView *iv = [[NSImageView alloc] initWithFrame:NSMakeRect(0, 0, icon.size.width, icon.size.height)];
		[iv setImage:icon];
		NSView *stack = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 260,
		    icon.size.height + tv.frame.size.height + 12)];
		[iv setFrameOrigin:NSMakePoint((260 - icon.size.width) / 2, tv.frame.size.height + 12)];
		[tv setFrameOrigin:NSMakePoint(0, 0)];
		[stack addSubview:tv];
		[stack addSubview:iv];
		content = stack;
	} else {
		content = tv;
	}

	NSPanel *panel = [[NSPanel alloc] initWithContentRect:NSMakeRect(0, 0, content.frame.size.width + 24,
	    content.frame.size.height + 16)
	    styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable
	    backing:NSBackingStoreBuffered defer:NO];
	[panel setTitle:[NSString stringWithFormat:@"About %@", title]];
	[panel setContentView:content];
	[panel center];
	[panel makeKeyAndOrderFront:nil];
	[panel setLevel:NSFloatingWindowLevel];
}
@end

static NSMenu *
cocoa_menu_build(const char *title, const void *metap,
                 NSDictionary<NSString *, NSArray<MenuEntry *> *> *cats,
                 NSArray<NSString *> *catOrder)
{
	RomMeta meta;
	memcpy(&meta, metap, sizeof meta);
	NSMenu *bar = [NSApp mainMenu];
	if(!bar) {
		/* SDL3 (under sdl2-compat) may never install a main menu — the
		   host owns the menu bar then */
		bar = [[NSMenu alloc] initWithTitle:@"MainMenu"];
		[NSApp setMenu:bar];
	}
	/* SDL3's menu object may arrive with autoenablesItems disabled and a
	   delegate that vetoes validation — our items would all render grey
	   (enabled=1 at build, greyed at display) */
	bar.autoenablesItems = YES;
	bar.delegate = nil;
	[bar removeAllItems];

	NSString *nsTitle = [NSString stringWithUTF8String:title];
	NSMenuItem *appItem = [[NSMenuItem alloc] initWithTitle:nsTitle action:nil keyEquivalent:@""];
	appItem.tag = 0xCAFE; /* the ownership marker cocoa_menu_check() looks for */
	NSMenu *appMenu = [[NSMenu alloc] initWithTitle:nsTitle];
	NSString *aboutTitle = [NSString stringWithFormat:@"About %@", nsTitle];
	NSMenuItem *about = [[NSMenuItem alloc] initWithTitle:aboutTitle
		action:@selector(aboutVolvelle:) keyEquivalent:@""];
	about.target = menuTarget;
	[appMenu addItem:about];
	NSString *hide = [[NSMenuItem alloc] initWithTitle:@"Hide Volvelle"
		action:@selector(hide:) keyEquivalent:@"h"];
	[appMenu addItem:hide];
	[appMenu addItem:[NSMenuItem separatorItem]];
	NSString *quit = [[NSMenuItem alloc] initWithTitle:@"Quit Volvelle"
		action:@selector(terminate:) keyEquivalent:@"q"];
	[appMenu addItem:quit];
	appItem.submenu = appMenu;
	[bar addItem:appItem];

	for(NSString *cat in catOrder) {
		NSArray<MenuEntry *> *entries = cats[cat];
		NSMenuItem *catItem = [[NSMenuItem alloc] initWithTitle:cat action:nil keyEquivalent:@""];
		NSMenu *submenu = [[NSMenu alloc] initWithTitle:cat];
		for(MenuEntry *entry in entries) {
			NSString *label = entry->label;
			NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:label
				action:@selector(invokeRoutine:) keyEquivalent:@""];
			if(entry->key >= 0x20 && entry->key < 0x7f) {
				item.keyEquivalent = [NSString stringWithFormat:@"%c", (char)entry->key];
				unsigned int flags = 0;
				if(entry->mod & 0x01) flags |= NSEventModifierFlagCommand;
				if(entry->mod & 0x02) flags |= NSEventModifierFlagOption;
				if(entry->mod & 0x04) flags |= NSEventModifierFlagShift;
				item.keyEquivalentModifierMask = flags;
			}
			item.target = entry;
			[submenu addItem:item];
		}
		catItem.submenu = submenu;
		[bar addItem:catItem];
	}
	[bar addItem:[NSMenuItem separatorItem]];
	NSMenuItem *windowItem = [[NSMenuItem alloc] initWithTitle:@"Window"
		action:nil keyEquivalent:@""];
	NSMenu *windowMenu = [[NSMenu alloc] initWithTitle:@"Window"];
	NSMenuItem *mini = [[NSMenuItem alloc] initWithTitle:@"Minimize"
		action:@selector(performMiniaturize:) keyEquivalent:@"m"];
	[windowMenu addItem:mini];
	windowItem.submenu = windowMenu;
	[bar addItem:windowItem];
	if(getenv("VOLVELLE_MENU_DEBUG")) {
		fprintf(stderr, "[menu] built: bar=%lu items=%lu mainMenu=%lu match=%d auto=%d\n",
		    (unsigned long)(uintptr_t)bar, (unsigned long)bar.itemArray.count, (unsigned long)(uintptr_t)[NSApp mainMenu],
		    bar == [NSApp mainMenu], (int)bar.autoenablesItems);
		NSMenuItem *appIt = bar.itemArray.firstObject;
		if(appIt) {
			NSMenu *sm = appIt.submenu;
			for(NSMenuItem *it in sm.itemArray)
				fprintf(stderr, "[menu]   app item '%s' enabled=%d target=%p\n",
				    it.title.UTF8String, (int)it.isEnabled, (void *)(__bridge void *)it.target);
		}
		for(NSMenuItem *ci in bar.itemArray) {
			if(ci.tag != 0xCAFE && ci.submenu) {
				NSMenuItem *first = ci.submenu.itemArray.firstObject;
				if(first) fprintf(stderr, "[menu]   %s: '%s' enabled=%d target=%p\n",
				    ci.title.UTF8String, first.title.UTF8String, (int)first.isEnabled, (void *)(__bridge void *)first.target);
			}
		}
	}
	return bar;
}

static MenuEntry *menuEntry(unsigned int routine, unsigned char mod, unsigned char key,
                            const char *label)
{
	MenuEntry *e = [MenuEntry new];
	e->routine = routine;
	e->mod = mod;
	e->key = key;
	e->label = [NSString stringWithUTF8String:label];
	if(!e->label) e->label = @"";
	return e;
}

/* SDL3 (under sdl2-compat) installs its own menu bar when the window
   activates — possibly long after our build. Re-assert whenever the
   ownership marker is gone; cheap (one item scan per pump). The ROM
   bytes and invoke callback persist in the load() statics. */
static int menuPending;
static unsigned char menuRomCache[262144];
static size_t menuRomLen;
static NSMenu *builtBar; /* the menu we built — kept alive across steals */
/* NSMenuItem.target is assign, not retained: the MenuEntry objects must
   outlive the menu bar or AppKit's dangling-target guard greys every
   item out. Held here; replaced (old ones released) on ROM swap. */
static NSDictionary<NSString *, NSArray<MenuEntry *> *> *liveEntries;
void
cocoa_menu_set_palette(const unsigned int *colors)
{
	if(colors) {
		menuPalette[0] = colors[0];
		menuPalette[1] = colors[1];
		menuPalette[2] = colors[2];
		menuPalette[3] = colors[3];
	}
}

void
cocoa_menu_check(void)
{
	if(!menuPending && menuInvoke) {
		NSArray<NSMenuItem *> *items = [NSApp mainMenu].itemArray;
		int ours = 0;
		for(NSMenuItem *it in items) if(it.tag == 0xCAFE) { ours = 1; break; }
		if(!ours) menuPending = 1;
	}
	static int checks;
	if(getenv("VOLVELLE_MENU_DEBUG") && (checks++ % 240) == 0) {
		NSArray<NSMenuItem *> *items = [NSApp mainMenu].itemArray;
		int found = 0;
		for(NSMenuItem *it in items) if(it.tag == 0xCAFE) found = 1;
		fprintf(stderr, "[menu] check #%d items=%lu ours=%d auto=%d delegate=%p\n", checks,
		    (unsigned long)items.count, found, (int)[NSApp mainMenu].autoenablesItems,
		    (void *)(__bridge void *)[NSApp mainMenu].delegate);
		for(NSMenuItem *ci in items) {
			if(ci.submenu && ci.tag != 0xCAFE) {
				NSMenuItem *first = ci.submenu.itemArray.firstObject;
				if(first) fprintf(stderr, "[menu] live %s: '%s' enabled=%d target=%p\n",
				    ci.title.UTF8String, first.title.UTF8String,
				    (int)first.isEnabled, (void *)(__bridge void *)first.target);
			}
		}
	}
	if(!menuPending) return;
	cocoa_menu_load(menuRomCache, menuRomLen, menuInvoke, menuInvokeCtx);
	menuPending = 0;
}

static void
collectEntry(void *ctx, const char *cat, unsigned char mod, unsigned char key,
             unsigned int routine, const char *label)
{
	NSDictionary<NSString *, id> *state =
	    (__bridge NSDictionary<NSString *, id> *)ctx;
	NSMutableDictionary *cats = state[@"cats"];
	NSMutableArray *catOrder = state[@"order"];
	/* best-effort: a ROM manifest may carry raw bytes that aren't valid
	   UTF-8; stringWithUTF8String yields nil and a nil dictionary key
	   throws — skip such entries instead of aborting the boot */
	NSString *c = cat ? [NSString stringWithUTF8String:cat] : nil;
	if(!c) return;
	if(!cats[c]) {
		cats[c] = [NSMutableArray array];
		[catOrder addObject:c]; /* the table's own order */
	}
	[cats[c] addObject:menuEntry(routine, mod, key, label)];
}

static id menuTarget;

void
cocoa_menu_load(const unsigned char *rom, size_t len,
                cocoa_menu_invoke_fn invoke, void *ctx)
{
	menuInvoke = invoke;
	menuInvokeCtx = ctx;
	if(rom && len <= sizeof menuRomCache) {
		memcpy(menuRomCache, rom, len);
		menuRomLen = len;
	}
	RomMeta meta;
	if(!rom_meta_parse(rom, len, &meta)) return;
	NSString *title = [NSString stringWithUTF8String:meta.name[0] ? meta.name : "Volvelle"];

	NSMutableDictionary *cats = [NSMutableDictionary dictionary];
	NSMutableArray *catOrder = [NSMutableArray array];
	NSDictionary *state = @{ @"cats": cats, @"order": catOrder };
	if(meta.manifest_addr) {
		manifest_parse(rom, len, meta.manifest_addr, (__bridge void *)state, collectEntry);
	}
	if(meta.icon_addr && meta.icon_addr + 144 <= len) {
		memcpy(menuIcon, rom + (meta.icon_addr - 0x100), 144);
		menuIconLen = 144;
	} else {
		menuIconLen = 0;
	}
	if(getenv("VOLVELLE_MENU_DEBUG")) {
		fprintf(stderr, "[menu] title=%s categories=%lu\n", meta.name, (unsigned long)catOrder.count);
		for(NSString *c in catOrder) {
			fprintf(stderr, "[menu]   %s:", c.UTF8String);
			for(MenuEntry *e in cats[c]) fprintf(stderr, " %s%s%s", e->label.UTF8String,
			    e->key >= 0x20 && e->key < 0x7f ? "=" : "", e->key >= 0x20 && e->key < 0x7f ? [NSString stringWithFormat:@"%c", (char)e->key].UTF8String : "");
			fprintf(stderr, "\n");
		}
	}

	menuTitle = title;
	menuCredits = [NSString stringWithFormat:@"%@\n\n%@\n\n%s",
	    [NSString stringWithUTF8String:meta.description],
	    [NSString stringWithUTF8String:meta.author],
	    meta.date];
	if(meta.bundle_degree)
		menuVersion = [NSString stringWithFormat:@"%uK", meta.bundle_degree / 2];
	else if(meta.varvara_degree)
		menuVersion = [NSString stringWithFormat:@"Varvara %uK", meta.varvara_degree / 2];
	menuTarget = menuTarget ?: [VolvelleMenuTarget new];

	liveEntries = cats; /* keeps the targets alive as long as the bar */
	builtBar = cocoa_menu_build(meta.name[0] ? meta.name : "Volvelle", &meta, cats, catOrder);
	if(!builtBar) {
		builtBar = [[NSMenu alloc] initWithTitle:@"MainMenu"];
		[NSApp setMenu:builtBar];
	}
}
