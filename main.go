package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"runtime/debug"
	"syscall"

	"github.com/askable/askable/app/mcp"
	"github.com/askable/askable/app/service"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

func runMCPStdio(args []string) {
	fs := flag.NewFlagSet("mcp", flag.ExitOnError)
	dataDir := fs.String("data-dir", "", "Askable data directory (default ~/.askable)")
	bridgeURL := fs.String("bridge-url", "", "Connect to a running Askable MCP bridge URL")
	_ = fs.Parse(args)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var exec mcp.Executor
	if *bridgeURL != "" {
		client := mcp.NewBridgeClient(*bridgeURL)
		if info, ok := mcp.DiscoverBridgeInfo(*dataDir); ok {
			client.SetToken(info.Token)
		}
		exec = client
	} else {
		adaptive := mcp.NewAdaptiveExecutor(*dataDir, func() (mcp.Executor, func(), error) {
			c, err := service.NewContainerWithOptions(*dataDir, service.ContainerOptions{DisableAuthAutoRefresh: true})
			if err != nil {
				return nil, nil, fmt.Errorf("failed to initialize Askable backend for MCP: %w", err)
			}
			return mcp.NewServer(c), c.Shutdown, nil
		})
		defer adaptive.Close()
		exec = adaptive
	}

	if err := mcp.ServeStdio(ctx, os.Stdin, os.Stdout, exec); err != nil && err != context.Canceled {
		log.Fatalf("MCP stdio server error: %v", err)
	}
}

func main() {
	defer func() {
		if rec := recover(); rec != nil {
			service.RecordCrash("", fmt.Sprint(rec), string(debug.Stack()))
			panic(rec)
		}
	}()
	if len(os.Args) > 1 && (os.Args[1] == "mcp" || os.Args[1] == "--mcp") {
		runMCPStdio(os.Args[2:])
		return
	}

	c, err := service.NewContainer("")
	if err != nil {
		log.Fatalf("failed to initialize Askable backend: %v", err)
	}
	mcpSrv := mcp.NewServer(c)
	mcpBridge, bridgeErr := mcp.StartBridge(c.Store.DataDir(), mcpSrv)
	if bridgeErr != nil {
		log.Printf("warning: failed to start MCP bridge: %v", bridgeErr)
	}
	if mcpBridge != nil {
		c.MCPService = service.NewMCPService(mcpBridgeAdapter{bridge: mcpBridge})
	} else {
		c.MCPService = service.NewMCPService(nil)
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
			application.NewService(c.AuthService),
			application.NewService(c.CloudService),
			application.NewService(c.EntitlementService),
			application.NewService(c.DeviceService),
			application.NewService(c.MCPService),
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
		if mcpBridge != nil {
			_ = mcpBridge.Close()
		}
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
	c.AuthService.SetOpenURL(app.Browser.OpenURL)
	c.AuthService.SetOnFocusWindow(func() {
		win.Show()
		win.Focus()
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(event *application.ApplicationEvent) {
		if rawURL := event.Context().URL(); rawURL != "" {
			c.AuthService.HandleCallbackURL(rawURL)
		}
	})
	for _, arg := range os.Args[1:] {
		c.AuthService.HandleCallbackURL(arg)
	}

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

type mcpBridgeAdapter struct {
	bridge *mcp.Bridge
}

func (a mcpBridgeAdapter) URL() string {
	if a.bridge == nil {
		return ""
	}
	return a.bridge.URL()
}

func (a mcpBridgeAdapter) Token() string {
	if a.bridge == nil {
		return ""
	}
	return a.bridge.Token()
}

func (a mcpBridgeAdapter) ListClients() []service.MCPClientInfo {
	if a.bridge == nil {
		return []service.MCPClientInfo{}
	}
	src := a.bridge.ListClients()
	out := make([]service.MCPClientInfo, 0, len(src))
	for _, client := range src {
		out = append(out, service.MCPClientInfo{
			ID: client.ID, Name: client.Name, Transport: client.Transport, ConnectedAt: client.ConnectedAt,
		})
	}
	return out
}

func (a mcpBridgeAdapter) DisconnectClient(id string) []service.MCPClientInfo {
	if a.bridge == nil {
		return []service.MCPClientInfo{}
	}
	_ = a.bridge.DisconnectClient(id)
	return a.ListClients()
}
