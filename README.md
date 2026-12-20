# Askable

使用 **Go + Wails v3 + React/TypeScript** 构建的桌面端 API 调试与 MITM 抓包工具。

品牌名 **Askable**（Ask + able）对应官方 Reqable「可请求的」含义：请求可被发起、拦截与调试。界面交互参考 Reqable 桌面端，核心引擎采用纯 Go 多包解耦，支持后续向移动端平滑扩展。

## 多包架构

- `engine/model`：Traffic、Rewrite、Workbench、Filter、Prefs 等领域模型
- `engine/proxy`：HTTP/1.1、HTTP/2、HTTPS MITM 代理服务器（含耗时追踪、Gzip/Deflate/Brotli/Zstd 解压、cURL 导出）
- `engine/capture`：流量录制生命周期与工作台实时聚合（书签 / 应用程序 / 域名路径树）
- `engine/filter`：快捷芯片、多条件搜索与工作台多维复合过滤
- `engine/rules`：重写引擎（重定向、替换请求、替换响应 Mock、修改请求/响应 7 种原子操作）
- `platform/`：`cert`（Root CA 与动态签发叶子证书）、`sysproxy`（系统代理控制）、`procinfo`（本地进程归属识别）
- `storage/`：本地 JSON 原子持久化（配置、重写规则与文件夹）
- `app/eventbus` & `app/service`：节流事件总线与 Wails v3 Service 绑定层
- `frontend/`：Wails v3 WebView 前端（Design Tokens、工作台、虚拟流量表、双栏详情检视器、重写规则管理器、REST Tab）

## 本地开发与构建

```bash
# 日常开发（前端热更新，Go 改动自动重启）
./scripts/dev.sh

# 发布 / 验收（前端产物嵌入二进制，改完必须重新构建）
cd frontend && npm install && npm run build
cd .. && go test -count=1 ./... && go build -o askable .
```

桌面端默认连接 `https://askable.shiguanglab.com`，可用 `SHIGUANG_ASKABLE_ORIGIN` 覆盖。云同步、更新检查、崩溃日志和使用统计都走这个服务。

推送 `v*` 标签后，GitHub Actions 会发布 macOS、Windows 和 Linux 安装包。Askable 服务仓库的 `v*` 标签会发布 `ghcr.io/shiguang-lab/askable-service`。


`scripts/dev.sh` 会拉起 Vite(127.0.0.1:3005)，再以 `FRONTEND_DEVSERVER_URL` 启动 Go 应用：
Wails 的 AssetServer 会把页面请求代理到 Vite，前端保存即热更新，无需重新构建或重启；
Go 源码变更由脚本轮询检测，自动重编译并重启进程。

注意：Wails 的 WebView 走 `wails://` 自定义协议，AssetServer 不支持 WebSocket，
因此 `vite.config.ts` 里显式设置了 `server.hmr.host = 127.0.0.1`，让 HMR 的 ws 直连 Vite，
绕开自定义协议。
