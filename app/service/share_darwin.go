//go:build darwin && cgo

package service

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework AppKit -framework Foundation

#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>

static NSSharingServicePicker *gAskableSharePicker = nil;

// askableShowShareFile presents NSSharingServicePicker.
// Anchor uses webview CSS coordinates (origin top-left): x,y,w,h.
// When w/h <= 0, falls back to the window center.
void askableShowShareFile(const char *pathCStr, double anchorX, double anchorY, double anchorW, double anchorH) {
	if (pathCStr == NULL) {
		return;
	}
	NSString *path = [NSString stringWithUTF8String:pathCStr];
	if (path.length == 0) {
		return;
	}
	NSURL *fileURL = [NSURL fileURLWithPath:path isDirectory:NO];
	if (fileURL == nil) {
		return;
	}

	void (^show)(void) = ^{
		gAskableSharePicker = [[NSSharingServicePicker alloc] initWithItems:@[fileURL]];
		NSWindow *window = [NSApp keyWindow];
		if (window == nil) {
			window = NSApp.mainWindow;
		}
		if (window == nil && NSApp.windows.count > 0) {
			window = NSApp.windows.firstObject;
		}
		NSView *view = window.contentView;
		if (view == nil) {
			return;
		}
		NSRect bounds = view.bounds;
		NSRect anchor;
		if (anchorW > 0.0 && anchorH > 0.0) {
			// Convert CSS top-left origin → AppKit bottom-left origin.
			CGFloat x = (CGFloat)anchorX;
			CGFloat h = (CGFloat)anchorH;
			CGFloat w = (CGFloat)anchorW;
			CGFloat yTop = (CGFloat)anchorY;
			if (x < 0) { x = 0; }
			if (yTop < 0) { yTop = 0; }
			if (x + w > bounds.size.width) { w = MAX(2.0, bounds.size.width - x); }
			if (yTop + h > bounds.size.height) { h = MAX(2.0, bounds.size.height - yTop); }
			anchor = NSMakeRect(x, bounds.size.height - yTop - h, w, h);
		} else {
			anchor = NSMakeRect(NSMidX(bounds) - 1.0, NSMidY(bounds) - 1.0, 2.0, 2.0);
		}
		// Open to the right of the row, matching official Reqable placement.
		[gAskableSharePicker showRelativeToRect:anchor ofView:view preferredEdge:NSRectEdgeMaxX];
	};

	if ([NSThread isMainThread]) {
		show();
	} else {
		dispatch_async(dispatch_get_main_queue(), show);
	}
}
*/
import "C"
import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func showSystemShareFile(path string, anchorX, anchorY, anchorW, anchorH float64) error {
	path = strings.TrimSpace(path)
	if path == "" {
		return fmt.Errorf("share path is empty")
	}
	if _, err := os.Stat(path); err != nil {
		return fmt.Errorf("share file missing: %w", err)
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	cPath := C.CString(abs)
	defer C.free(unsafe.Pointer(cPath))

	app := applicationGet()
	show := func() {
		C.askableShowShareFile(cPath, C.double(anchorX), C.double(anchorY), C.double(anchorW), C.double(anchorH))
	}
	if app != nil {
		application.InvokeSync(show)
		return nil
	}
	show()
	return nil
}
