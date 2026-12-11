//go:build darwin && cgo

package procinfo

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework Cocoa -framework Foundation

#import <Cocoa/Cocoa.h>
#import <Foundation/Foundation.h>
#import <libproc.h>
#include <stdlib.h>
#include <string.h>

static NSString *askableLocalizedBundleName(NSBundle *bundle, NSString *bundlePath) {
	NSArray<NSString *> *langs = [NSLocale preferredLanguages];
	if (langs.count == 0) {
		langs = @[@"zh-Hans", @"zh_CN", @"en"];
	}
	NSArray<NSString *> *locs = [bundle localizations];
	if (locs.count > 0) {
		NSArray<NSString *> *matched = [NSBundle preferredLocalizationsFromArray:locs forPreferences:langs];
		for (NSString *loc in matched) {
			NSString *stringsPath = [bundle pathForResource:@"InfoPlist" ofType:@"strings" inDirectory:nil forLocalization:loc];
			if (stringsPath.length > 0) {
				NSDictionary *dict = [NSDictionary dictionaryWithContentsOfFile:stringsPath];
				if (dict != nil) {
					NSString *dn = dict[@"CFBundleDisplayName"];
					if ([dn isKindOfClass:[NSString class]] && dn.length > 0) {
						return dn;
					}
					NSString *bn = dict[@"CFBundleName"];
					if ([bn isKindOfClass:[NSString class]] && bn.length > 0) {
						return bn;
					}
				}
			}
		}
	}

	NSDictionary *locInfo = [bundle localizedInfoDictionary];
	NSString *dn = locInfo[@"CFBundleDisplayName"];
	if ([dn isKindOfClass:[NSString class]] && dn.length > 0) {
		return dn;
	}
	NSString *bn = locInfo[@"CFBundleName"];
	if ([bn isKindOfClass:[NSString class]] && bn.length > 0) {
		return bn;
	}

	NSDictionary *info = [bundle infoDictionary];
	dn = info[@"CFBundleDisplayName"];
	if ([dn isKindOfClass:[NSString class]] && dn.length > 0) {
		return dn;
	}
	bn = info[@"CFBundleName"];
	if ([bn isKindOfClass:[NSString class]] && bn.length > 0) {
		return bn;
	}

	NSString *disp = [[NSFileManager defaultManager] displayNameAtPath:bundlePath];
	if ([[disp lowercaseString] hasSuffix:@".app"] && disp.length > 4) {
		disp = [disp substringToIndex:disp.length - 4];
	}
	return disp;
}

static char *askableDupNSString(NSString *s) {
	if (s == nil || s.length == 0) {
		return NULL;
	}
	const char *utf8 = [s UTF8String];
	if (utf8 == NULL) {
		return NULL;
	}
	return strdup(utf8);
}

static int askableResolvePIDPath(int pid, char **outExecPath, char **outBundlePath) {
	*outExecPath = NULL;
	*outBundlePath = NULL;
	if (pid <= 0) {
		return 0;
	}
	char pathBuf[PROC_PIDPATHINFO_MAXSIZE];
	memset(pathBuf, 0, sizeof(pathBuf));
	int ret = proc_pidpath(pid, pathBuf, sizeof(pathBuf));
	if (ret <= 0 || pathBuf[0] == '\0') {
		return 0;
	}
	@autoreleasepool {
		NSString *execStr = [NSString stringWithUTF8String:pathBuf];
		*outExecPath = askableDupNSString(execStr);
		if (execStr == nil) {
			return 0;
		}
		NSArray<NSString *> *parts = [execStr pathComponents];
		NSString *accum = @"";
		for (NSString *part in parts) {
			if ([part isEqualToString:@"/"]) {
				accum = @"/";
				continue;
			}
			accum = [accum stringByAppendingPathComponent:part];
			if ([[part lowercaseString] hasSuffix:@".app"]) {
				*outBundlePath = askableDupNSString(accum);
				break;
			}
		}
		return 1;
	}
}

static int askableExtractAppBundleInfo(const char *bundlePathC, char **outName, char **outID, void **outPNG, int *outPNGLen) {
	*outName = NULL;
	*outID = NULL;
	*outPNG = NULL;
	*outPNGLen = 0;
	if (bundlePathC == NULL || bundlePathC[0] == '\0') {
		return 0;
	}
	@autoreleasepool {
		NSString *bundlePath = [NSString stringWithUTF8String:bundlePathC];
		if (bundlePath == nil) {
			return 0;
		}
		NSBundle *bundle = [NSBundle bundleWithPath:bundlePath];
		if (bundle != nil) {
			*outName = askableDupNSString(askableLocalizedBundleName(bundle, bundlePath));
			*outID = askableDupNSString([bundle bundleIdentifier]);
		}
		if (*outName == NULL) {
			NSString *base = [[bundlePath lastPathComponent] stringByDeletingPathExtension];
			*outName = askableDupNSString(base);
		}
		NSImage *icon = [[NSWorkspace sharedWorkspace] iconForFile:bundlePath];
		if (icon != nil) {
			const NSInteger sz = 64;
			NSBitmapImageRep *rep = [[NSBitmapImageRep alloc]
				initWithBitmapDataPlanes:NULL
							  pixelsWide:sz
							  pixelsHigh:sz
						   bitsPerSample:8
						 samplesPerPixel:4
								hasAlpha:YES
								isPlanar:NO
						  colorSpaceName:NSCalibratedRGBColorSpace
							 bytesPerRow:0
							bitsPerPixel:0];
			if (rep != nil) {
				[NSGraphicsContext saveGraphicsState];
				NSGraphicsContext *ctx = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
				[NSGraphicsContext setCurrentContext:ctx];
				[ctx setImageInterpolation:NSImageInterpolationHigh];
				[icon drawInRect:NSMakeRect(0, 0, sz, sz)
						fromRect:NSZeroRect
					   operation:NSCompositingOperationCopy
						fraction:1.0];
				[NSGraphicsContext restoreGraphicsState];
				NSData *png = [rep representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
				if (png != nil && png.length > 0) {
					void *buf = malloc((size_t)png.length);
					if (buf != NULL) {
						memcpy(buf, png.bytes, (size_t)png.length);
						*outPNG = buf;
						*outPNGLen = (int)png.length;
					}
				}
			}
		}
		return 1;
	}
}
*/
import "C"

import (
	"encoding/base64"
	"path/filepath"
	"strings"
	"sync"
	"unsafe"
)

var (
	bundleCacheMu sync.Mutex
	bundleCache   = make(map[string]Info)
)

func enrichDarwinProcessInfo(pid int, fallbackName string) Info {
	var cExec *C.char
	var cBundle *C.char
	ok := C.askableResolvePIDPath(C.int(pid), &cExec, &cBundle)
	var execPath, bundlePath string
	if cExec != nil {
		execPath = C.GoString(cExec)
		C.free(unsafe.Pointer(cExec))
	}
	if cBundle != nil {
		bundlePath = C.GoString(cBundle)
		C.free(unsafe.Pointer(cBundle))
	}

	if ok == 0 || execPath == "" {
		return Info{
			AppName: fallbackName,
			AppID:   strings.ToLower(fallbackName),
			PID:     pid,
		}
	}

	if bundlePath == "" {
		base := filepath.Base(execPath)
		if base == "" || base == "." {
			base = fallbackName
		}
		return Info{
			AppName: base,
			AppID:   strings.ToLower(base),
			AppPath: execPath,
			PID:     pid,
		}
	}

	resolved := resolveAppBundle(bundlePath)
	resolved.PID = pid
	return resolved
}

func enrichBundlePathForTest(execPath string) Info {
	parts := strings.Split(execPath, "/")
	var accum string
	for _, part := range parts {
		if part == "" {
			continue
		}
		accum += "/" + part
		if strings.HasSuffix(strings.ToLower(part), ".app") {
			return resolveAppBundle(accum)
		}
	}
	return Info{AppPath: execPath}
}

func resolveAppBundle(bundlePath string) Info {
	bundleCacheMu.Lock()
	if cached, found := bundleCache[bundlePath]; found {
		bundleCacheMu.Unlock()
		return cached
	}
	bundleCacheMu.Unlock()

	cB := C.CString(bundlePath)
	defer C.free(unsafe.Pointer(cB))

	var cName, cID *C.char
	var cPNG unsafe.Pointer
	var cPNGLen C.int

	bundleCacheMu.Lock()
	if cached, found := bundleCache[bundlePath]; found {
		bundleCacheMu.Unlock()
		return cached
	}
	C.askableExtractAppBundleInfo(cB, &cName, &cID, &cPNG, &cPNGLen)
	var name, appID, iconDataURL string
	if cName != nil {
		name = C.GoString(cName)
		C.free(unsafe.Pointer(cName))
	}
	if cID != nil {
		appID = C.GoString(cID)
		C.free(unsafe.Pointer(cID))
	}
	if cPNG != nil && cPNGLen > 0 {
		pngBytes := C.GoBytes(cPNG, cPNGLen)
		C.free(cPNG)
		iconDataURL = "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes)
	}
	if name == "" {
		name = strings.TrimSuffix(filepath.Base(bundlePath), ".app")
	}
	if appID == "" {
		appID = strings.ToLower(name)
	}
	resolved := Info{
		AppName: name,
		AppID:   appID,
		AppPath: bundlePath,
		AppIcon: iconDataURL,
	}
	bundleCache[bundlePath] = resolved
	bundleCacheMu.Unlock()
	return resolved
}
