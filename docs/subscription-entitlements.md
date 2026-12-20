# Askable 订阅等级与功能权限矩阵

本文档定义 Askable 桌面端在 **Free（免费版）/ Pro（专业版）/ Ultra（旗舰版）** 三档订阅下的功能开放范围、配额上限及后端拦截边界。

## 试用

- Pro 试用为 30 天，从用户主动开始时计算，登录不会自动开始。
- 试用期间按 Pro 执行，来源标记为 `trial`。Ultra 专属能力在试用期间仍然关闭。
- 试用需要登录。账号和硬件设备都只能试用一次；用过付费席位的设备、开通过付费会员的账号不能再试用。
- 试用只允许 1 台设备。同一台设备重装后，未到期的试用继续剩余天数。
- 试用必须在线领取。许可证最长 7 天，且不会超过试用到期时间。
- 试用期间购买后，试用立即结束，付费时长和设备席位按所选套餐生效，剩余试用天数不叠加。
- 试用到期后恢复 Free。已保存的数据保留，超出免费配额的部分停止生效。
- 云同步在试用期间使用 Pro 的 100 MB 额度。

## 一、核心原则

1. **未登录 = Free（零门槛使用）**：
   - 游客态（未登录）与已登录但未订阅的账号，默认加载后端内置的 `Free` 策略。
   - 不对核心抓包、基础接口调试、常用拦截能力做“一刀切封死”，而是通过**每类规则少量配额（以 3 为基准）**开放完整体验，依靠**规则/集合上限、多设备数、自动化/压测/高阶协议**区分付费档位。
2. **后端唯一真源**：
   - 所有功能开关与配额上限由 Go 后端统一判决与截断（Service + Engine + MCP + LocalAPI），前端仅消费只读状态用于展示配额进度与升级引导。
   - 当前仓库已在 `storage/auth.go`、`app/service/auth_service.go` 与 `frontend/src/types/models.ts` 预留了 `AuthUser.roles` 与 `AuthUser.entitlements` 字段，后续可在此基础上接入签名 `license_token` 校验与 `app/entitlement` 策略模块。

---

## 二、数量与配额控制矩阵

| 功能模块 | 对应代码模块 | Free（未登录 / 免费账号） | Pro（专业版） | Ultra（旗舰版） |
| --- | --- | --- | --- | --- |
| **重写规则（Rewrite）** | `RewriteService` / `engine/rules/rewrite.go` | **最多启用 3 条**（开放全部动作类型，含 Body/正则替换） | 无限制 | 无限制 |
| **脚本规则（Python Script）** | `ScriptService` / `engine/rules/script.go` | **最多启用 3 条** | 无限制 | 无限制 |
| **网关规则（Gateway）** | `InterceptionConfig.GatewayRules` | **最多启用 3 条** | 无限制 | 无限制 |
| **镜像规则（Mirror）** | `InterceptionConfig.MirrorRules` | **最多启用 3 条** | 无限制 | 无限制 |
| **断点规则（Breakpoint）** | `InterceptionConfig.BreakpointRules` | **最多启用 3 条**（同时暂停最多 2 个请求） | 无限制 | 无限制 |
| **SSL 代理自定义策略** | `SSLProxyProfiles`（`engine/proxy/interception.go`） | 内置预设 + **自定义 3 个** | 无限制 | 无限制 |
| **接口集合（Collections）** | `WorkspaceService`（`SavedRequest`） | **最多 3 个文件夹 / 30 个保存接口** | 无限制 | 无限制 |
| **环境变量（Environments）** | `WorkspaceService`（`Environment`） | **最多 3 套环境 / 每套 15 个变量** | 无限制 | 无限制 |
| **书签（Bookmarks）** | `CaptureService`（`BookmarkConfig`） | **最多 10 条** | 无限制 | 无限制 |
| **调试历史保留** | `DebugSessionMeta` / `Prefs.HistoryRetentionDays` | **保留 14 天**（或最近 10 个会话） | **保留 30 天+** | **永久保留** |
| **HAR 导出条数** | `CaptureService.ExportHAR` | 单次最多 **20 条** | 无限制 | 无限制 |
| **WebSocket 并发连接** | `rest_websocket.go` | 同时最多 **2 个** Tab | 无限制 | 无限制 |
| **同时登录设备数** | `AuthService` | **1 台** | **6 台** | **10 台+** |

---

## 三、功能门禁矩阵（按能力分层）

| 能力分类 | 功能模块 | 对应代码模块 | Free（基础体验） | Pro（完整本地高级调试） | Ultra（自动化 / 压测 / AI 工程） |
| --- | --- | --- | --- | --- | --- |
| **基础调试** | **HTTP / HTTPS 抓包、过滤与 REST 发送** | `proxy.Server` / `engine/filter` / `RestService` | ✅ 完整可用（含 cURL 导入导出、Raw 报文） | ✅ | ✅ |
| **代理与拦截** | **网络限速（Throttling）** | `InterceptionConfig.Throttling` | ✅ 开放**内置弱网预设**（3G/4G/高延迟等） | ✅ **自定义**上下行带宽与延迟 | ✅ |
| | **二级代理（Secondary Proxy）** | `ProxyService.SetSecondaryProxy` / `SetSecondaryProxyRules` | ✅ 开放 **1 条**基础 HTTP 上游代理 | ✅ 按主机匹配的 HTTP / SOCKS5 多规则 | ✅ |
| | **无痕模式 / 极速模式 / 数据脱敏** | `IncognitoMode` / `TurboMode` / `Prefs.DataMasking` | ⚠️ 开放无痕模式；极速模式放 Pro。数据脱敏是 Pro 能力，开启后 API 和 MCP 导出中的 Cookie、Authorization 等敏感字段替换为 `******` | ✅ 全解锁 | ✅ |
| **效率与移动** | **请求对比（Diff）** | `CompareModal.tsx` | ✅ 基础对比（同时最多 2 项） | ✅ 无限制多请求/响应对比 | ✅ |
| | **ADB Android 装证** | `platform/adb` / `PlatformService` | ✅ 单设备检测与证书导出引导 | ✅ 一键自动推送与多设备支持 | ✅ |
| | **独立原生弹窗** | `OpenRecordWindow` / `OpenToolWindow` | ⚠️ 最多同时打开 **1 个**独立窗 | ✅ 无限制 | ✅ |
| | **开发者工具箱（27 项）** | `ToolboxService` / `toolCatalog.ts` | ✅ 基础常用全开放（Base64/URL/JSON/Hash/时间戳/UUID） | ✅ 全部 27 项（含 RSA/AES 全模式/HMAC/JWT 验签） | ✅ |
| **高阶协议** | **gRPC & Protobuf** | `grpc_invoke.go` / `grpc_reflection.go` / `grpc_stream.go` / `proto_local.go` | ✅ **Unary 单次调用**（最多导入 **3 个** `.proto`） | ✅ 无限 `.proto` + Server Reflection | ✅ 全套（含**双向流式**与规范库管理） |
| | **重放与压测（Replay）** | `ReplayRecordOptions` | ✅ 单次直接重放 / 编辑重放 | ✅ 定时/延时重放（限低并发） | ✅ **多次循环 + `performanceMode` 高性能压测** |
| **自动化与服务** | **MCP Server & Bridge** | `app/mcp`（`server.go` / `bridge.go`） | ⚠️ 仅只读查询（如 `capture_record_filter` / `tab_list`，每日 20 次） | ⚠️ 基础读取与 REST 发送（每日 200 次） | ✅ **全量 MCP 工具无限制** |
| | **LocalAPI 本地控制接口** | `app/service/local_api.go` | ❌ | ❌（或仅只读查询） | ✅ **全解锁** |
| | **报告服务器（Report Server）** | `ReportService` | ❌ | ❌ | ✅ **全解锁** |

---

## 四、防破解、防篡改与全链路拦截架构

1. **凭证防伪与硬件绑定**：
   - `AuthService` 替换当前仅 Base64 解码的 `decodeJWTPayloadUser`，改用内置只读 Ed25519 公钥（支持多 `kid` 轮换）校验服务端签发的 `license_token`。
   - 付费套餐只接受 audience 为 `askable-desktop` 且带有本机 `device_id` 的许可证。OAuth 访问令牌只用于登录身份。
   - 许可证中的 `features` / `quotas` 只能收紧本地套餐策略，不能放宽。
   - `license_token` 绑定本机硬件指纹 `device_id`（macOS `IOPlatformUUID` / Windows `MachineGuid` 加盐派生），防止跨机拷贝凭证。
   - `RefreshToken` 与 `LicenseToken` 迁入系统钥匙串（macOS Keychain / Windows Credential Manager，或加密凭证存储），并维护受 HMAC 保护的本地单调在线时间戳以防系统时间回拨；未登录、验签失败、过期或指纹不匹配时一律静默降级为 `FreePolicy`。
2. **Go 后端 4 处精准设防**：
   - **Service 层**：`RewriteService`、`ScriptService`、`ProxyService`、`CaptureService`、`RestService`、`WorkspaceService`、`ToolboxService`、`PlatformService`、`ReportService` 在写入/调用入口校验权限与配额，返回统一错误码 `ERR_PLAN_REQUIRED:<plan>:<feature>` 或 `ERR_QUOTA_EXCEEDED:<quotaKey>:<limit>`。
   - **Engine 层硬截断**：代理转发、脚本、限速、SSL 和断点读取截断后的生效配置；界面和落盘仍保留原始规则。重写规则在执行时按套餐上限截断。
   - **MCP Server 统一守卫**：`app/mcp/server.go` 的 `CallTool` 入口按工具分级与每日调用次数限制校验（Free 只读 20 次/日，Pro 200 次/日，Ultra 全量工具无限制）。
   - **LocalAPI 统一守卫**：`app/service/local_api.go` 的 `LocalAPI.Serve` 入口拦截 `/capture/rewrite/*`，非 Ultra 返回 `403`。
3. **前端零信任与编译加固**：
   - 后端暴露只读 `EntitlementService.GetSnapshot()` 与 `entitlement:updated` 事件供前端渲染配额计数（如 `2 / 3`）和升级弹窗，前端不做任何权限判决。
   - 禁止单一全局 `IsPro()` 开关；发布构建关闭 WebView DevTools，配合 `-ldflags="-s -w"`、`garble` 混淆与系统代码签名公证。
