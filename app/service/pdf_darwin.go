//go:build darwin && cgo

package service

/*
#cgo CFLAGS: -x objective-c -fobjc-arc
#cgo LDFLAGS: -framework WebKit -framework AppKit -framework Foundation

#import <WebKit/WebKit.h>
#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#include <stdlib.h>
#include <string.h>

static char *askableDupErr(const char *msg) {
	if (msg == NULL) msg = "pdf export failed";
	return strdup(msg);
}

// askableHTMLToPDF renders HTML offscreen via WKWebView and writes a PDF.
// Returns 0 on success; non-zero on failure. Caller frees *outErr with free().
int askableHTMLToPDF(const char *htmlCStr, const char *pathCStr, char **outErr) {
	if (htmlCStr == NULL || pathCStr == NULL) {
		if (outErr) *outErr = askableDupErr("missing html or path");
		return 1;
	}
	__block int result = 1;
	__block char *errMsg = NULL;
	dispatch_semaphore_t sem = dispatch_semaphore_create(0);

	void (^work)(void) = ^{
		@autoreleasepool {
			NSString *html = [NSString stringWithUTF8String:htmlCStr];
			NSString *path = [NSString stringWithUTF8String:pathCStr];
			if (html.length == 0 || path.length == 0) {
				errMsg = askableDupErr("empty html or path");
				dispatch_semaphore_signal(sem);
				return;
			}

			WKWebViewConfiguration *cfg = [[WKWebViewConfiguration alloc] init];
			WKWebView *webView = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 800, 1100) configuration:cfg];
			__block WKWebView *retained = webView;
			[webView loadHTMLString:html baseURL:nil];

			dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.5 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
				if (@available(macOS 11.0, *)) {
					WKPDFConfiguration *pdfCfg = [[WKPDFConfiguration alloc] init];
					[retained createPDFWithConfiguration:pdfCfg completionHandler:^(NSData *pdfData, NSError *error) {
						if (error != nil || pdfData == nil) {
							const char *m = error.localizedDescription.UTF8String;
							errMsg = askableDupErr(m);
						} else if (![pdfData writeToFile:path atomically:YES]) {
							errMsg = askableDupErr("write pdf failed");
						} else {
							result = 0;
						}
						retained = nil;
						dispatch_semaphore_signal(sem);
					}];
				} else {
					errMsg = askableDupErr("PDF export requires macOS 11+");
					retained = nil;
					dispatch_semaphore_signal(sem);
				}
			});
		}
	};

	if ([NSThread isMainThread]) {
		work();
	} else {
		dispatch_async(dispatch_get_main_queue(), work);
	}
	dispatch_semaphore_wait(sem, DISPATCH_TIME_FOREVER);
	if (outErr) {
		*outErr = errMsg;
	} else if (errMsg) {
		free(errMsg);
	}
	return result;
}
*/
import "C"
import (
	"fmt"
	"path/filepath"
	"strings"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// SavePDFFromHTML opens a native save dialog and writes HTML rendered as PDF.
func (s *PlatformService) SavePDFFromHTML(defaultName, html string) (bool, error) {
	app := applicationGet()
	if app == nil {
		return false, fmt.Errorf("application not ready")
	}
	defaultName = strings.TrimSpace(defaultName)
	if defaultName == "" {
		defaultName = "collection.pdf"
	}
	defaultName = filepath.Base(defaultName)
	if !strings.HasSuffix(strings.ToLower(defaultName), ".pdf") {
		defaultName += ".pdf"
	}

	dlg := app.Dialog.SaveFileWithOptions(&application.SaveFileDialogOptions{
		CanCreateDirectories:     true,
		CanSelectHiddenExtension: true,
		AllowOtherFileTypes:      true,
		Title:                    "保存",
		Filename:                 defaultName,
		Filters: []application.FileFilter{
			{DisplayName: "PDF 文件", Pattern: "*.pdf"},
			{DisplayName: "所有文件", Pattern: "*"},
		},
	})
	dlg.SetFilename(defaultName)
	path, err := dlg.PromptForSingleSelection()
	if err != nil {
		return false, err
	}
	path = strings.TrimSpace(path)
	if path == "" {
		return false, nil
	}
	if !strings.HasSuffix(strings.ToLower(path), ".pdf") {
		path += ".pdf"
	}

	chtml := C.CString(html)
	cpath := C.CString(path)
	defer C.free(unsafe.Pointer(chtml))
	defer C.free(unsafe.Pointer(cpath))

	var errMsg *C.char
	code := C.askableHTMLToPDF(chtml, cpath, &errMsg)
	if errMsg != nil {
		msg := C.GoString(errMsg)
		C.free(unsafe.Pointer(errMsg))
		if code != 0 {
			return false, fmt.Errorf("%s", msg)
		}
	}
	if code != 0 {
		return false, fmt.Errorf("pdf export failed")
	}
	return true, nil
}
