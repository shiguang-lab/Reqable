package main

import (
	"strings"

	"github.com/askable/askable/app/service"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func setupApplicationMenu(app *application.App, c *service.Container) {
	root := application.NewMenu()

	menuItems := make(map[string]*application.MenuItem)
	emitAction := func(id, label string) func(*application.Context) {
		return func(_ *application.Context) {
			if c != nil && c.Bus != nil {
				c.Bus.Emit("menu:action", map[string]any{
					"id":    id,
					"label": label,
				})
			}
		}
	}

	addAction := func(m *application.Menu, id, label string) *application.MenuItem {
		item := m.Add(label).OnClick(emitAction(id, label))
		menuItems[id] = item
		return item
	}

	// 1. Askable
	appMenu := root.AddSubmenu("Askable")
	appMenu.Add("关于 Askable").OnClick(func(_ *application.Context) {
		app.Menu.ShowAbout()
	})
	addAction(appMenu, "app.checkUpdate", "检查更新…")
	appMenu.AddSeparator()
	addAction(appMenu, "app.preferences", "首选项").SetAccelerator("CmdOrCtrl+,")
	appMenu.AddSeparator()
	appMenu.AddSubmenu("服务")
	if svcItem := appMenu.FindByLabel("服务"); svcItem != nil {
		svcItem.SetRole(application.ServicesMenu)
	}
	appMenu.AddSeparator()
	appMenu.Add("隐藏 Askable").SetAccelerator("CmdOrCtrl+h").SetRole(application.Hide)
	appMenu.Add("隐藏其他").SetAccelerator("CmdOrCtrl+OptionOrAlt+h").SetRole(application.HideOthers)
	appMenu.Add("全部显示").SetRole(application.ShowAll)
	appMenu.AddSeparator()
	appMenu.Add("退出 Askable").SetAccelerator("CmdOrCtrl+q").SetRole(application.Quit)

	// 2. 文件
	fileMenu := root.AddSubmenu("文件")
	addAction(fileMenu, "file.newHttp", "新建HTTP").SetAccelerator("CmdOrCtrl+t")
	addAction(fileMenu, "file.newHttpRaw", "新建HTTP报文")
	addAction(fileMenu, "file.newWebSocket", "新建WebSocket")
	addAction(fileMenu, "file.newGrpc", "新建gRPC")
	fileMenu.AddSeparator()
	addAction(fileMenu, "file.openFile", "打开文件").SetAccelerator("CmdOrCtrl+o")
	addAction(fileMenu, "file.openRecent", "打开最近").SetAccelerator("CmdOrCtrl+Shift+o")
	fileMenu.AddSeparator()
	addAction(fileMenu, "file.openChrome", "打开Chrome")
	addAction(fileMenu, "file.openFirefox", "打开Firefox")
	addAction(fileMenu, "file.openElectron", "打开Electron应用")
	fileMenu.AddSeparator()
	addAction(fileMenu, "file.openClipboard", "从剪贴板打开")
	fileMenu.AddSeparator()
	addAction(fileMenu, "file.closeTab", "关闭Tab").SetAccelerator("CmdOrCtrl+w")
	addAction(fileMenu, "file.closeAllTabs", "关闭全部Tab").SetAccelerator("CmdOrCtrl+Shift+w")

	// 3. 工具
	toolsMenu := root.AddSubmenu("工具")
	addAction(toolsMenu, "tools.commandPalette", "命令面板").SetAccelerator("CmdOrCtrl+Shift+p")
	toolsMenu.AddSeparator()
	addAction(toolsMenu, "tools.proxyTerminal", "代理终端").SetAccelerator("OptionOrAlt+t")
	addAction(toolsMenu, "tools.scriptEnv", "脚本环境")
	addAction(toolsMenu, "tools.mcp", "MCP")
	addAction(toolsMenu, "tools.curlOptions", "cURL选项")
	toolsMenu.AddSeparator()
	addAction(toolsMenu, "tools.grpc", "gRPC")
	addAction(toolsMenu, "tools.protobuf", "Protobuf")
	toolsMenu.AddSeparator()
	addAction(toolsMenu, "tools.accessToken", "访问令牌")
	toolsMenu.AddSeparator()

	decodeMenu := toolsMenu.AddSubmenu("解码")
	for _, label := range []string{"Base64", "URL", "JWT", "JSON转义", "Unicode"} {
		addAction(decodeMenu, "tools.decode."+label, label)
	}
	encodeMenu := toolsMenu.AddSubmenu("编码")
	for _, label := range []string{"Base64", "URL", "JSON转义", "Unicode"} {
		addAction(encodeMenu, "tools.encode."+label, label)
	}
	hashMenu := toolsMenu.AddSubmenu("Hash")
	for _, label := range []string{"MD5", "SHA-1", "SHA-224", "SHA-256", "SHA-384", "SHA-512", "SHA-512/224", "SHA-512/256"} {
		addAction(hashMenu, "tools.hash."+label, label)
	}
	hmacMenu := toolsMenu.AddSubmenu("HMAC")
	for _, label := range []string{"MD5", "SHA-1", "SHA-224", "SHA-256", "SHA-384", "SHA-512", "SHA-512/224", "SHA-512/256"} {
		addAction(hmacMenu, "tools.hmac."+label, label)
	}
	encryptMenu := toolsMenu.AddSubmenu("加密")
	for _, label := range []string{"AES - CBC", "AES - CFB", "AES - CTR", "AES - ECB", "AES - OFB", "AES - SIC", "AES - GCM"} {
		addAction(encryptMenu, "tools.encrypt."+label, label)
	}
	decryptMenu := toolsMenu.AddSubmenu("解密")
	for _, label := range []string{"AES - CBC", "AES - CFB", "AES - CTR", "AES - ECB", "AES - OFB", "AES - SIC", "AES - GCM"} {
		addAction(decryptMenu, "tools.decrypt."+label, label)
	}
	viewerMenu := toolsMenu.AddSubmenu("视图")
	for _, label := range []string{"JSON", "XML", "Hex", "图片", "色彩"} {
		addAction(viewerMenu, "tools.viewer."+label, label)
	}

	toolsMenu.AddSeparator()
	addAction(toolsMenu, "tools.timestamp", "时间戳")
	addAction(toolsMenu, "tools.uuid", "UUID")
	addAction(toolsMenu, "tools.regex", "正则表达式")
	addAction(toolsMenu, "tools.qrcode", "二维码")
	addAction(toolsMenu, "tools.ipLookup", "IP查询")

	// 4. 视图
	viewMenu := root.AddSubmenu("视图")
	addAction(viewMenu, "view.workbench", "工作台").SetAccelerator("F1")
	addAction(viewMenu, "view.collections", "集合").SetAccelerator("F2")
	addAction(viewMenu, "view.environments", "环境变量").SetAccelerator("F3")
	addAction(viewMenu, "view.history", "历史").SetAccelerator("F4")
	addAction(viewMenu, "view.devices", "设备")
	addAction(viewMenu, "view.toolbox", "工具箱").SetAccelerator("F5")
	viewMenu.AddSeparator()
	addAction(viewMenu, "view.toggleSidebar", "展开侧边栏").SetAccelerator("CmdOrCtrl+Shift+[")
	addAction(viewMenu, "view.toggleSplit", "垂直布局").SetAccelerator("CmdOrCtrl+Shift+]")
	addAction(viewMenu, "view.zenMode", "禅模式").SetAccelerator("CmdOrCtrl+Shift+\\")
	viewMenu.AddSeparator()
	addAction(viewMenu, "view.quickbar", "自定义快捷栏")
	viewMenu.AddSeparator()
	viewMenu.Add("放大").SetAccelerator("CmdOrCtrl+=").SetRole(application.ZoomIn)
	viewMenu.Add("缩小").SetAccelerator("CmdOrCtrl+-").SetRole(application.ZoomOut)
	viewMenu.Add("重置缩放").SetAccelerator("CmdOrCtrl+0").SetRole(application.ResetZoom)

	// 5. 调试
	debugMenu := root.AddSubmenu("调试")
	addAction(debugMenu, "debug.toggleRun", "运行").SetAccelerator("CmdOrCtrl+g")
	debugMenu.AddSeparator()
	addAction(debugMenu, "debug.sslProxy", "SSL代理").SetAccelerator("CmdOrCtrl+OptionOrAlt+p")
	debugMenu.AddSeparator()

	addRuleSubmenu := func(title, prefix, createLabel, enableAccel, addAccel, manageAccel string) {
		sub := debugMenu.AddSubmenu(title)
		enableItem := addAction(sub, prefix+".enable", "启用")
		if enableAccel != "" {
			enableItem.SetAccelerator(enableAccel)
		}
		sub.AddSeparator()
		addItem := addAction(sub, prefix+".add", createLabel)
		if addAccel != "" {
			addItem.SetAccelerator(addAccel)
		}
		manageItem := addAction(sub, prefix+".manage", "管理规则")
		if manageAccel != "" {
			manageItem.SetAccelerator(manageAccel)
		}
	}
	addRuleSubmenu("镜像", "debug.mirror", "添加规则", "CmdOrCtrl+Shift+m", "OptionOrAlt+Shift+m", "OptionOrAlt+m")
	addRuleSubmenu("网关", "debug.gateway", "添加规则", "CmdOrCtrl+Shift+g", "OptionOrAlt+Shift+g", "OptionOrAlt+g")
	addRuleSubmenu("重写", "debug.rewrite", "添加规则", "CmdOrCtrl+Shift+k", "OptionOrAlt+Shift+k", "OptionOrAlt+k")
	addRuleSubmenu("断点", "debug.breakpoint", "添加规则", "CmdOrCtrl+Shift+b", "OptionOrAlt+Shift+b", "OptionOrAlt+b")
	addRuleSubmenu("脚本", "debug.script", "添加规则", "CmdOrCtrl+Shift+s", "OptionOrAlt+Shift+p", "OptionOrAlt+p")
	debugMenu.AddSeparator()
	addRuleSubmenu("反向代理", "debug.reverseProxy", "新建反向代理", "", "", "")
	addRuleSubmenu("访问控制", "debug.accessControl", "添加规则", "", "", "")
	addRuleSubmenu("网络限制", "debug.throttling", "添加规则", "", "", "")
	addRuleSubmenu("报告服务器", "debug.reportServer", "新建报告服务器", "", "", "")
	debugMenu.AddSeparator()

	deviceSub := debugMenu.AddSubmenu("设备")
	addAction(deviceSub, "debug.device.qrcode", "设备二维码")
	deviceSub.AddSeparator()
	addAction(deviceSub, "debug.device.collab", "协同控制")
	addAction(deviceSub, "debug.device.discovery", "设备发现")
	debugMenu.AddSeparator()
	addAction(debugMenu, "debug.dnsCache", "DNS缓存")
	addAction(debugMenu, "debug.turboMode", "极速模式").SetAccelerator("F9")
	addAction(debugMenu, "debug.incognito", "无痕模式").SetAccelerator("F10")

	// 6. 代理
	proxyMenu := root.AddSubmenu("代理")
	addAction(proxyMenu, "proxy.systemProxy", "系统代理").SetAccelerator("F12")
	addAction(proxyMenu, "proxy.autoEnable", "自动启用")
	proxyMenu.AddSeparator()
	addAction(proxyMenu, "proxy.editPort", "修改端口号")
	proxyMenu.AddSeparator()
	addAction(proxyMenu, "proxy.http", "Http 代理")
	addAction(proxyMenu, "proxy.https", "Https 代理")
	addAction(proxyMenu, "proxy.socks", "Socks 代理")
	proxyMenu.AddSeparator()
	secondaryMenu := proxyMenu.AddSubmenu("二级代理")
	addAction(secondaryMenu, "proxy.secondary.enable", "启用")
	secondaryMenu.AddSeparator()
	addAction(secondaryMenu, "proxy.secondary.add", "添加规则")
	addAction(secondaryMenu, "proxy.secondary.manage", "管理规则")
	proxyMenu.AddSeparator()
	addAction(proxyMenu, "proxy.helper", "代理辅助工具")

	// 7. 证书
	certMenu := root.AddSubmenu("证书")
	addAction(certMenu, "cert.viewCA", "查看CA证书")
	certMenu.AddSeparator()
	addAction(certMenu, "cert.installLocal", "安装CA证书到本机")
	addAction(certMenu, "cert.installAndroid", "安装CA证书到Android设备")
	addAction(certMenu, "cert.installIOS", "安装CA证书到iOS设备")
	addAction(certMenu, "cert.installFirefox", "安装CA证书到Firefox浏览器")
	addAction(certMenu, "cert.installJava", "安装CA证书到Java VM")
	certMenu.AddSeparator()
	addAction(certMenu, "cert.manageCA", "管理CA证书")
	exportCertMenu := certMenu.AddSubmenu("导出CA证书")
	addAction(exportCertMenu, "cert.export.crt", "导出CA公钥证书(.crt)")
	addAction(exportCertMenu, "cert.export.pem", "导出CA公钥证书(.pem)")
	addAction(exportCertMenu, "cert.export.0", "导出CA公钥证书(.0)")
	exportCertMenu.AddSeparator()
	addAction(exportCertMenu, "cert.export.p12", "导出CA证书(.p12)")
	certMenu.AddSeparator()
	addAction(certMenu, "cert.sslCerts", "SSL证书")

	// 8. 窗口
	winMenu := root.AddSubmenu("窗口")
	if winItem := root.FindByLabel("窗口"); winItem != nil {
		winItem.SetRole(application.WindowMenu)
	}
	winMenu.Add("最小化").SetAccelerator("CmdOrCtrl+m").SetRole(application.Minimise)
	winMenu.Add("缩放").SetRole(application.Zoom)
	winMenu.Add("进入全屏幕").SetAccelerator("Ctrl+CmdOrCtrl+f").SetRole(application.ToggleFullscreen)
	winMenu.AddSeparator()
	winMenu.Add("全部置于顶层").SetRole(application.BringAllToFront)

	// 9. 帮助
	helpMenu := root.AddSubmenu("帮助")
	addAction(helpMenu, "help.account", "账号")
	addAction(helpMenu, "help.shortcuts", "快捷键")
	addAction(helpMenu, "help.website", "网站")
	addAction(helpMenu, "help.docs", "文档")
	addAction(helpMenu, "help.github", "Github")
	helpMenu.AddSeparator()
	addAction(helpMenu, "help.recovery", "数据恢复")
	addAction(helpMenu, "help.feedback", "问题反馈")
	addAction(helpMenu, "help.terms", "服务条款")
	helpMenu.AddSeparator()
	addAction(helpMenu, "help.changelog", "更新日志")

	app.Menu.Set(root)

	syncMenu := func() {
		if c == nil {
			return
		}
		setCheck := func(id string, checked bool) {
			if item := menuItems[id]; item != nil {
				item.SetChecked(checked)
			}
		}
		running := false
		if c.ProxyService != nil {
			running = c.ProxyService.GetStatus().Running
		}
		if item := menuItems["debug.toggleRun"]; item != nil {
			label := "运行"
			if running {
				label = "停止"
			}
			item.SetLabel(label)
		}
		if c.Prefs != nil {
			setCheck("proxy.autoEnable", c.Prefs.AutoSystemProxy)
			setCheck("proxy.secondary.enable", strings.TrimSpace(c.Prefs.SecondaryProxyURL) != "")
		}
		if c.ProxySrv != nil {
			cfg := c.ProxySrv.Interception().GetConfig()
			setCheck("debug.sslProxy", cfg.SSLProxyingEnabled)
			setCheck("debug.mirror.enable", cfg.MirrorEnabled)
			setCheck("debug.gateway.enable", cfg.GatewayEnabled)
			if c.Rewrite != nil {
				setCheck("debug.rewrite.enable", c.Rewrite.GetConfig().GlobalEnabled)
			}
			setCheck("debug.breakpoint.enable", cfg.BreakpointEnabled)
			setCheck("debug.script.enable", cfg.ScriptEnabled)
			setCheck("debug.throttling.enable", cfg.Throttling.Enabled)
			setCheck("debug.turboMode", cfg.TurboMode)
			setCheck("debug.incognito", cfg.IncognitoMode)
		}
		if c.ProxyService != nil {
			setCheck("proxy.systemProxy", c.ProxyService.GetStatus().OverrideSystemProxy)
		}
	}
	syncMenu()

	eventID := func(e *application.CustomEvent) string {
		if e == nil {
			return ""
		}
		var payload map[string]any
		switch data := e.Data.(type) {
		case []any:
			if len(data) > 0 {
				payload, _ = data[0].(map[string]any)
			}
		case map[string]any:
			payload = data
		}
		if payload == nil {
			return ""
		}
		id, _ := payload["id"].(string)
		return id
	}
	app.Event.On("menu:action", func(e *application.CustomEvent) {
		if eventID(e) != "" {
			syncMenu()
		}
	})
	for _, name := range []string{"proxy:state", "interception:updated", "prefs:updated", "rewrite:updated"} {
		app.Event.On(name, func(_ *application.CustomEvent) { syncMenu() })
	}
}
