package main

import (
	"embed"
	"log"

	"github.com/askable/askable/app/service"
	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func main() {
	c, err := service.NewContainer("")
	if err != nil {
		log.Fatalf("failed to initialize Askable backend: %v", err)
	}

	app := application.New(application.Options{
		Name:        "Askable",
		Description: "Askable — API Debugging & MITM Proxy",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(c.ProxyService),
			application.NewService(c.CaptureService),
			application.NewService(c.RewriteService),
			application.NewService(c.SettingsService),
			application.NewService(c.RestService),
			application.NewService(c.WorkspaceService),
			application.NewService(c.ScriptService),
			application.NewService(c.PlatformService),
			application.NewService(c.ToolboxService),
			application.NewService(c.ReportService),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	c.Bus.SetEmitter(app.Event)
	app.OnShutdown(func() {
		c.Shutdown()
	})
	setupApplicationMenu(app, c)

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:                      "Askable",
		Width:                      1360,
		Height:                     860,
		MinWidth:                   960,
		MinHeight:                  640,
		BackgroundColour:           application.NewRGB(57, 57, 57),
		URL:                        "/",
		DefaultContextMenuDisabled: true,
		Mac: application.MacWindow{
			TitleBar: application.MacTitleBarHidden,
			Backdrop: application.MacBackdropNormal,
		},
	})
	setupNativeWindowDrag(app, win, appIcon)

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
