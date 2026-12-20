//go:build darwin && cgo

package main

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa

#import <Cocoa/Cocoa.h>

typedef struct {
	double x;
	double y;
	double width;
	double height;
} AskableRect;

@interface AskableDragRegionView : NSView
@property (nonatomic, strong) NSMutableArray<NSValue*>* dragRects;
@property (nonatomic, strong) NSMutableArray<NSValue*>* noDragRects;
@property (nonatomic, assign) BOOL hasSyncedRegions;
@end

@implementation AskableDragRegionView

- (instancetype)initWithFrame:(NSRect)frameRect {
	self = [super initWithFrame:frameRect];
	if (self) {
		_dragRects = [NSMutableArray new];
		_noDragRects = [NSMutableArray new];
		_hasSyncedRegions = NO;
	}
	return self;
}

- (BOOL)isOpaque {
	return NO;
}

- (BOOL)mouseDownCanMoveWindow {
	return NO;
}

- (BOOL)acceptsFirstMouse:(NSEvent*)event {
	return YES;
}

- (NSView*)hitTest:(NSPoint)point {
	NSWindow* win = self.window;
	if (win == nil || ([win styleMask] & NSWindowStyleMaskFullScreen) != 0) {
		return nil;
	}

	NSEvent* current = [NSApp currentEvent];
	if (current == nil) {
		return nil;
	}
	NSEventType type = [current type];
	BOOL isLeftMouse = (type == NSEventTypeLeftMouseDown ||
		type == NSEventTypeLeftMouseDragged ||
		type == NSEventTypeLeftMouseUp);
	if (!isLeftMouse || ([current modifierFlags] & NSEventModifierFlagControl) != 0) {
		return nil;
	}

	NSRect bounds = self.bounds;
	CGFloat x = point.x;
	CGFloat yTop = bounds.size.height - point.y;

	// Preserve native window resize borders and macOS traffic light buttons.
	if (x < 6.0 || x > bounds.size.width - 6.0 || yTop < 4.0) {
		return nil;
	}
	if (yTop <= 34.0 && x < 78.0) {
		return nil;
	}

	if (!self.hasSyncedRegions) {
		return (yTop <= 30.0) ? self : nil;
	}

	NSPoint topPt = NSMakePoint(x, yTop);
	BOOL inDrag = NO;
	for (NSValue* val in self.dragRects) {
		if (NSPointInRect(topPt, [val rectValue])) {
			inDrag = YES;
			break;
		}
	}
	if (!inDrag) {
		return nil;
	}
	for (NSValue* val in self.noDragRects) {
		if (NSPointInRect(topPt, [val rectValue])) {
			return nil;
		}
	}
	return self;
}

- (void)mouseDown:(NSEvent*)event {
	NSWindow* win = self.window;
	if (win == nil || ([win styleMask] & NSWindowStyleMaskFullScreen) != 0) {
		[super mouseDown:event];
		return;
	}
	if ([event clickCount] >= 2) {
		NSString* pref = [[NSUserDefaults standardUserDefaults] stringForKey:@"AppleActionOnDoubleClick"];
		if ([pref isEqualToString:@"None"]) {
			return;
		}
		if ([pref isEqualToString:@"Minimize"]) {
			[win miniaturize:nil];
			return;
		}
		[win zoom:nil];
		return;
	}
	[win performWindowDragWithEvent:event];
}

@end

static AskableDragRegionView* askableEnsureDragOverlay(NSWindow* win) {
	if (win == nil) {
		return nil;
	}
	NSView* contentView = [win contentView];
	if (contentView == nil) {
		return nil;
	}
	for (NSView* sub in [contentView subviews]) {
		if ([sub isKindOfClass:[AskableDragRegionView class]]) {
			return (AskableDragRegionView*)sub;
		}
	}
	AskableDragRegionView* overlay = [[AskableDragRegionView alloc] initWithFrame:[contentView bounds]];
	[overlay setAutoresizingMask:NSViewWidthSizable | NSViewHeightSizable];
	[contentView addSubview:overlay positioned:NSWindowAbove relativeTo:nil];
	return overlay;
}

static void askableSetAppIcon(const void* data, int length) {
	if (data == NULL || length <= 0 || NSApp == nil) {
		return;
	}
	NSData* imgData = [NSData dataWithBytes:data length:(NSUInteger)length];
	NSImage* img = [[NSImage alloc] initWithData:imgData];
	if (img != nil) {
		[NSApp setApplicationIconImage:img];
	}
}

static void askableApplySubmenuMinWidth(NSMenu* menu, double topMinWidth, double subMinWidth, int depth) {
	if (menu == nil) {
		return;
	}
	if (depth == 1) {
		if ([menu minimumWidth] < topMinWidth) {
			[menu setMinimumWidth:topMinWidth];
		}
	} else if (depth >= 2) {
		if ([menu minimumWidth] < subMinWidth) {
			[menu setMinimumWidth:subMinWidth];
		}
	}
	NSMenu* servicesMenu = (NSApp != nil) ? [NSApp servicesMenu] : nil;
	for (NSMenuItem* item in [menu itemArray]) {
		NSMenu* sub = [item submenu];
		if (sub != nil && sub != servicesMenu) {
			askableApplySubmenuMinWidth(sub, topMinWidth, subMinWidth, depth + 1);
		}
	}
}

static void askableApplyMenuMinWidth(double topMinWidth, double subMinWidth) {
	if (NSApp == nil) {
		return;
	}
	askableApplySubmenuMinWidth([NSApp mainMenu], topMinWidth, subMinWidth, 0);
}

static void askableInstallDragOverlay(void* nsWinPtr) {
	if (nsWinPtr == NULL) {
		return;
	}
	NSWindow* win = (__bridge NSWindow*)nsWinPtr;
	askableEnsureDragOverlay(win);
}

static void askableUpdateDragRegions(void* nsWinPtr, const AskableRect* dragPtr, int dragCount, const AskableRect* noDragPtr, int noDragCount) {
	if (nsWinPtr == NULL) {
		return;
	}
	NSWindow* win = (__bridge NSWindow*)nsWinPtr;
	AskableDragRegionView* overlay = askableEnsureDragOverlay(win);
	if (overlay == nil) {
		return;
	}
	[overlay.dragRects removeAllObjects];
	for (int i = 0; i < dragCount; i++) {
		NSRect r = NSMakeRect(dragPtr[i].x, dragPtr[i].y, dragPtr[i].width, dragPtr[i].height);
		[overlay.dragRects addObject:[NSValue valueWithRect:r]];
	}
	[overlay.noDragRects removeAllObjects];
	for (int i = 0; i < noDragCount; i++) {
		NSRect r = NSMakeRect(noDragPtr[i].x, noDragPtr[i].y, noDragPtr[i].width, noDragPtr[i].height);
		[overlay.noDragRects addObject:[NSValue valueWithRect:r]];
	}
	overlay.hasSyncedRegions = YES;
}
*/
import "C"
import (
	"encoding/json"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

type dragRectDTO struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type dragRegionsPayload struct {
	Drag   []dragRectDTO `json:"drag"`
	NoDrag []dragRectDTO `json:"noDrag"`
}

func setupNativeWindowDrag(app *application.App, win application.Window, appIcon []byte) {
	app.Event.OnApplicationEvent(events.Mac.ApplicationDidFinishLaunching, func(_ *application.ApplicationEvent) {
		application.InvokeSync(func() {
			if len(appIcon) > 0 {
				C.askableSetAppIcon(unsafe.Pointer(&appIcon[0]), C.int(len(appIcon)))
			}
			C.askableApplyMenuMinWidth(196.0, 185.0)
			nw := win.NativeWindow()
			if nw != nil {
				C.askableInstallDragOverlay(unsafe.Pointer(nw))
			}
		})
	})

	app.Event.On("askable:drag-regions", func(e *application.CustomEvent) {
		var payload dragRegionsPayload
		if e != nil && e.Data != nil {
			data := e.Data
			if arr, ok := data.([]any); ok && len(arr) > 0 {
				data = arr[0]
			}
			if raw, err := json.Marshal(data); err == nil {
				_ = json.Unmarshal(raw, &payload)
			}
		}

		dragC := make([]C.AskableRect, len(payload.Drag))
		for i, r := range payload.Drag {
			dragC[i] = C.AskableRect{
				x:      C.double(r.X),
				y:      C.double(r.Y),
				width:  C.double(r.Width),
				height: C.double(r.Height),
			}
		}
		noDragC := make([]C.AskableRect, len(payload.NoDrag))
		for i, r := range payload.NoDrag {
			noDragC[i] = C.AskableRect{
				x:      C.double(r.X),
				y:      C.double(r.Y),
				width:  C.double(r.Width),
				height: C.double(r.Height),
			}
		}

		application.InvokeSync(func() {
			nw := win.NativeWindow()
			if nw == nil {
				return
			}
			var dragPtr *C.AskableRect
			var noDragPtr *C.AskableRect
			if len(dragC) > 0 {
				dragPtr = &dragC[0]
			}
			if len(noDragC) > 0 {
				noDragPtr = &noDragC[0]
			}
			C.askableUpdateDragRegions(
				unsafe.Pointer(nw),
				dragPtr,
				C.int(len(dragC)),
				noDragPtr,
				C.int(len(noDragC)),
			)
		})
	})
}
