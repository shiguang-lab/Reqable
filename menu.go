package main

import (
	"fmt"
	"strings"

	"github.com/askable/askable/app/service"
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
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
	addCheckAction := func(m *application.Menu, id, label string) *application.MenuItem {
		item := m.AddCheckbox(label, false).OnClick(emitAction(id, label))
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

	// 3. 编辑（macOS WKWebView 需要原生 Edit 菜单角色才能响应 ⌘C/⌘V/⌘X/⌘A/⌘Z）
	editMenu := root.AddSubmenu("编辑")
	if editItem := root.FindByLabel("编辑"); editItem != nil {
		editItem.SetRole(application.EditMenu)
	}
	editMenu.Add("撤销").SetAccelerator("CmdOrCtrl+z").SetRole(application.Undo)
	editMenu.Add("重做").SetAccelerator("CmdOrCtrl+Shift+z").SetRole(application.Redo)
	editMenu.AddSeparator()
	editMenu.Add("剪切").SetAccelerator("CmdOrCtrl+x").SetRole(application.Cut)
	editMenu.Add("复制").SetAccelerator("CmdOrCtrl+c").SetRole(application.Copy)
	editMenu.Add("粘贴").SetAccelerator("CmdOrCtrl+v").SetRole(application.Paste)
	editMenu.Add("删除").SetRole(application.Delete)
	editMenu.Add("全选").SetAccelerator("CmdOrCtrl+a").SetRole(application.SelectAll)

	// 4. 工具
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
	addAction(viewMenu, "view.devices", "设备").SetAccelerator("F5")
	addAction(viewMenu, "view.toolbox", "工具箱").SetAccelerator("F6")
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
	addCheckAction(debugMenu, "debug.toggleRun", "运行").SetAccelerator("CmdOrCtrl+g")
	debugMenu.AddSeparator()
	addAction(debugMenu, "debug.sslProxy", "SSL代理").SetAccelerator("CmdOrCtrl+OptionOrAlt+p")
	debugMenu.AddSeparator()

	type ruleMenuEntry struct {
		name     string
		enabled  bool
		onToggle func()
	}
	type ruleMenuSpec struct {
		title       string
		prefix      string
		createLabel string
		enableAccel string
		addAccel    string
		manageAccel string
		parentItem  *application.MenuItem
		submenu     *application.Menu
	}
	ruleSpecs := make(map[string]*ruleMenuSpec)

	rebuildRuleSubmenu := func(spec *ruleMenuSpec, globalEnabled bool, entries []ruleMenuEntry) {
		if spec == nil || spec.submenu == nil {
			return
		}
		if spec.parentItem != nil {
			spec.parentItem.SetChecked(globalEnabled)
		}
		spec.submenu.Clear()

		enableLabel := "启用"
		if globalEnabled {
			enableLabel = "禁用"
		}
		enableItem := spec.submenu.Add(enableLabel).OnClick(emitAction(spec.prefix+".enable", enableLabel))
		if spec.enableAccel != "" {
			enableItem.SetAccelerator(spec.enableAccel)
		}
		menuItems[spec.prefix+".enable"] = enableItem

		if len(entries) > 0 {
			spec.submenu.AddSeparator()
			limit := len(entries)
			if limit > 50 {
				limit = 50
			}
			for i := 0; i < limit; i++ {
				entry := entries[i]
				name := strings.TrimSpace(entry.name)
				if name == "" {
					name = "未命名"
				}
				label := fmt.Sprintf("规则 %d: %s", i+1, name)
				item := spec.submenu.AddCheckbox(label, entry.enabled)
				item.SetEnabled(globalEnabled)
				if entry.onToggle != nil {
					toggle := entry.onToggle
					item.OnClick(func(_ *application.Context) {
						toggle()
					})
				}
			}
		}

		spec.submenu.AddSeparator()
		addItem := spec.submenu.Add(spec.createLabel).OnClick(emitAction(spec.prefix+".add", spec.createLabel))
		if spec.addAccel != "" {
			addItem.SetAccelerator(spec.addAccel)
		}
		menuItems[spec.prefix+".add"] = addItem

		manageItem := spec.submenu.Add("管理规则").OnClick(emitAction(spec.prefix+".manage", "管理规则"))
		if spec.manageAccel != "" {
			manageItem.SetAccelerator(spec.manageAccel)
		}
		menuItems[spec.prefix+".manage"] = manageItem

		spec.submenu.Update()
	}

	addRuleSubmenu := func(title, prefix, createLabel, enableAccel, addAccel, manageAccel string) {
		sub := debugMenu.AddSubmenu(title)
		spec := &ruleMenuSpec{
			title:       title,
			prefix:      prefix,
			createLabel: createLabel,
			enableAccel: enableAccel,
			addAccel:    addAccel,
			manageAccel: manageAccel,
			parentItem:  debugMenu.FindByLabel(title),
			submenu:     sub,
		}
		ruleSpecs[prefix] = spec
		rebuildRuleSubmenu(spec, false, nil)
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
	addCheckAction(debugMenu, "debug.dnsCache", "DNS缓存")
	addCheckAction(debugMenu, "debug.turboMode", "极速模式").SetAccelerator("F9")
	addCheckAction(debugMenu, "debug.incognito", "无痕模式").SetAccelerator("F10")

	// 6. 代理
	proxyMenu := root.AddSubmenu("代理")
	addCheckAction(proxyMenu, "proxy.systemProxy", "系统代理").SetAccelerator("F12")
	addCheckAction(proxyMenu, "proxy.autoEnable", "自动启用")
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
	addAction(helpMenu, "help.github", "Github")
	helpMenu.AddSeparator()
	addAction(helpMenu, "help.recovery", "数据恢复")
	addAction(helpMenu, "help.feedback", "问题反馈")
	addAction(helpMenu, "help.terms", "服务条款")
	helpMenu.AddSeparator()
	addAction(helpMenu, "help.changelog", "更新日志")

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
			item.SetChecked(running)
		}
		if c.Prefs != nil {
			setCheck("proxy.autoEnable", c.Prefs.AutoSystemProxy)
			secondaryOn := strings.TrimSpace(c.Prefs.SecondaryProxyURL) != ""
			for _, rule := range c.Prefs.SecondaryProxyRules {
				if rule.Enabled && strings.TrimSpace(rule.URL) != "" {
					secondaryOn = true
					break
				}
			}
			setCheck("proxy.secondary.enable", secondaryOn)
		}
		if c.ProxySrv != nil {
			cfg := c.ProxySrv.Interception().GetConfig()

			mirrorEntries := make([]ruleMenuEntry, 0, len(cfg.MirrorRules))
			for _, r := range cfg.MirrorRules {
				ruleID, nextEnabled := r.ID, !r.Enabled
				mirrorEntries = append(mirrorEntries, ruleMenuEntry{
					name:    r.Name,
					enabled: r.Enabled,
					onToggle: func() {
						if c.ProxyService == nil {
							return
						}
						cur := c.ProxySrv.Interception().GetConfig()
						for idx := range cur.MirrorRules {
							if cur.MirrorRules[idx].ID == ruleID {
								cur.MirrorRules[idx].Enabled = nextEnabled
								break
							}
						}
						_, _ = c.ProxyService.SetInterceptionConfig(cur)
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.mirror"], cfg.MirrorEnabled, mirrorEntries)
			if c.ProxyService != nil && c.Prefs != nil {
				reverseEntries := make([]ruleMenuEntry, 0, len(c.Prefs.ReverseProxies))
				for _, rule := range c.Prefs.ReverseProxies {
					ruleID, nextEnabled := rule.ID, !rule.Enabled
					reverseEntries = append(reverseEntries, ruleMenuEntry{
						name:    rule.Name,
						enabled: rule.Enabled,
						onToggle: func() {
							cur := c.ProxyService.GetReverseProxies()
							for i := range cur {
								if cur[i].ID == ruleID {
									cur[i].Enabled = nextEnabled
									_, _ = c.ProxyService.SaveReverseProxy(cur[i])
									break
								}
							}
						},
					})
				}
				rebuildRuleSubmenu(ruleSpecs["debug.reverseProxy"], c.Prefs.ReverseProxyEnabled, reverseEntries)
			}

			gatewayEntries := make([]ruleMenuEntry, 0, len(cfg.GatewayRules))
			for _, r := range cfg.GatewayRules {
				ruleID, nextEnabled := r.ID, !r.Enabled
				gatewayEntries = append(gatewayEntries, ruleMenuEntry{
					name:    r.Name,
					enabled: r.Enabled,
					onToggle: func() {
						if c.ProxyService == nil {
							return
						}
						cur := c.ProxySrv.Interception().GetConfig()
						for idx := range cur.GatewayRules {
							if cur.GatewayRules[idx].ID == ruleID {
								cur.GatewayRules[idx].Enabled = nextEnabled
								break
							}
						}
						_, _ = c.ProxyService.SetInterceptionConfig(cur)
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.gateway"], cfg.GatewayEnabled, gatewayEntries)
			rebuildRuleSubmenu(ruleSpecs["debug.accessControl"], cfg.GatewayEnabled, gatewayEntries)

			if c.Rewrite != nil {
				rwCfg := c.Rewrite.GetConfig()
				rwEntries := make([]ruleMenuEntry, 0, len(rwCfg.Rules))
				for _, r := range rwCfg.Rules {
					ruleID, nextEnabled := r.ID, !r.IsEnabled
					rwEntries = append(rwEntries, ruleMenuEntry{
						name:    r.Name,
						enabled: r.IsEnabled,
						onToggle: func() {
							if c.RewriteService != nil {
								_, _ = c.RewriteService.ToggleRuleEnabled(ruleID, nextEnabled)
							}
						},
					})
				}
				rebuildRuleSubmenu(ruleSpecs["debug.rewrite"], rwCfg.GlobalEnabled, rwEntries)
			}

			bpEntries := make([]ruleMenuEntry, 0, len(cfg.BreakpointRules))
			for _, r := range cfg.BreakpointRules {
				ruleID, nextEnabled := r.ID, !r.Enabled
				bpEntries = append(bpEntries, ruleMenuEntry{
					name:    r.Name,
					enabled: r.Enabled,
					onToggle: func() {
						if c.ProxyService == nil {
							return
						}
						cur := c.ProxySrv.Interception().GetConfig()
						for idx := range cur.BreakpointRules {
							if cur.BreakpointRules[idx].ID == ruleID {
								cur.BreakpointRules[idx].Enabled = nextEnabled
								break
							}
						}
						_, _ = c.ProxyService.SetInterceptionConfig(cur)
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.breakpoint"], cfg.BreakpointEnabled, bpEntries)

			scriptEntries := make([]ruleMenuEntry, 0, len(cfg.ScriptRules))
			for _, r := range cfg.ScriptRules {
				ruleCopy := r
				ruleCopy.Enabled = !r.Enabled
				scriptEntries = append(scriptEntries, ruleMenuEntry{
					name:    r.Name,
					enabled: r.Enabled,
					onToggle: func() {
						if c.ScriptService != nil {
							_, _ = c.ScriptService.SaveRule(ruleCopy)
						}
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.script"], cfg.ScriptEnabled, scriptEntries)

			var throttlingEntries []ruleMenuEntry
			if cfg.Throttling.LatencyMs > 0 || cfg.Throttling.DownloadKBps > 0 || cfg.Throttling.UploadKBps > 0 {
				label := fmt.Sprintf("延迟 %dms · 下载 %dKB/s · 上传 %dKB/s", cfg.Throttling.LatencyMs, cfg.Throttling.DownloadKBps, cfg.Throttling.UploadKBps)
				throttlingEntries = append(throttlingEntries, ruleMenuEntry{
					name:    label,
					enabled: cfg.Throttling.Enabled,
					onToggle: func() {
						if c.ProxyService == nil {
							return
						}
						cur := c.ProxySrv.Interception().GetConfig()
						cur.Throttling.Enabled = !cur.Throttling.Enabled
						_, _ = c.ProxyService.SetInterceptionConfig(cur)
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.throttling"], cfg.Throttling.Enabled, throttlingEntries)
			setCheck("debug.dnsCache", !cfg.DNSCacheDisabled)
			setCheck("debug.turboMode", cfg.TurboMode)
			setCheck("debug.incognito", cfg.IncognitoMode)
		}
		if c.ReportService != nil {
			status := c.ReportService.Status()
			var reportEntries []ruleMenuEntry
			if status.Running && status.Addr != "" {
				reportEntries = append(reportEntries, ruleMenuEntry{
					name:    status.Addr,
					enabled: true,
					onToggle: func() {
						_ = c.ReportService.Stop()
					},
				})
			}
			rebuildRuleSubmenu(ruleSpecs["debug.reportServer"], status.Running, reportEntries)
		}
		if c.ProxyService != nil {
			setCheck("proxy.systemProxy", c.ProxyService.GetStatus().OverrideSystemProxy)
		}
		root.Update()
	}
	syncMenu()
	app.Menu.Set(root)
	syncMenu()
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(_ *application.ApplicationEvent) {
		syncMenu()
	})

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
