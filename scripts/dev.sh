#!/usr/bin/env bash
# 本地开发：Vite(3005) + Wails 应用。
# - 调试始终连 FRONTEND_DEVSERVER_URL（不回退嵌入静态资源）
# - Vite 独立 nohup 守护，脚本被杀 / 终端退出时尽量不带走 Vite
# - 主循环会检测 Vite 挂掉并自动拉起
# 用法：./scripts/dev.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

PORT=3005
DEV_URL="http://127.0.0.1:$PORT"
APP_DIR="$HOME/Applications/Askable.app"
BIN="$APP_DIR/Contents/MacOS/Askable"
LAUNCHER="$APP_DIR/Contents/MacOS/Askable-launch"
VITE_LOG="/tmp/askable-vite.log"
VITE_PID_FILE="/tmp/askable-vite.pid"
APP_PID=""
STOP=0

cleanup() {
  STOP=1
  # 只杀 App；Vite 留给下次复用（避免「脚本一停 Vite 就挂 → App FATAL」）
  if [ -n "$APP_PID" ]; then
    kill "$APP_PID" 2>/dev/null || true
  fi
  pkill -f "$APP_DIR/Contents/MacOS/Askable" 2>/dev/null || true
  echo "[dev] 已退出（Vite 仍保留在 $PORT，需要停掉请: kill \$(lsof -t -iTCP:$PORT -sTCP:LISTEN)）"
  exit 0
}
trap cleanup INT TERM

goHash() {
  find . -name '*.go' -not -path './frontend/*' -print0 2>/dev/null \
    | xargs -0 stat -f '%m %N' 2>/dev/null \
    | sort | shasum | awk '{print $1}'
}

viteListening() {
  lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1
}

startVite() {
  if viteListening; then
    echo "[dev] 复用已在运行的 Vite ($PORT)"
    return 0
  fi
  [ -d frontend/node_modules ] || (cd frontend && npm install)
  echo "[dev] 启动 Vite，日志：$VITE_LOG"
  # 独立进程组 + nohup，避免父 shell/脚本退出时被 SIGHUP
  (
    cd "$ROOT/frontend" || exit 1
    exec nohup npm run dev >>"$VITE_LOG" 2>&1
  ) &
  local npm_pid=$!
  echo "$npm_pid" >"$VITE_PID_FILE"
  disown "$npm_pid" 2>/dev/null || true

  for _ in $(seq 1 80); do
    viteListening && break
    # npm 已死则失败
    if ! kill -0 "$npm_pid" 2>/dev/null; then
      echo "[dev] Vite 进程退出，见 $VITE_LOG"
      tail -40 "$VITE_LOG" || true
      return 1
    fi
    sleep 0.2
  done
  if ! viteListening; then
    echo "[dev] Vite 启动超时，见 $VITE_LOG"
    tail -40 "$VITE_LOG" || true
    return 1
  fi
  echo "[dev] Vite 已就绪 (npm pid=$npm_pid, port=$PORT)"
}

ensureVite() {
  if viteListening; then
    return 0
  fi
  echo "[dev] 检测到 Vite 不在线，正在拉起…"
  startVite
}

ensureAppBundle() {
  mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"
  if [ -f build/darwin/Info.plist ]; then
    cp build/darwin/Info.plist "$APP_DIR/Contents/Info.plist"
    /usr/libexec/PlistBuddy -c 'Set :CFBundleExecutable Askable-launch' "$APP_DIR/Contents/Info.plist" 2>/dev/null \
      || true
  fi
  if [ -f build/darwin/AppIcon.icns ]; then
    cp build/darwin/AppIcon.icns "$APP_DIR/Contents/Resources/AppIcon.icns"
  fi
  # 调试模式强制连本地 Vite；打包产物另走 embed，不走此 launcher
  cat > "$LAUNCHER" <<EOF
#!/bin/bash
DIR="\$(cd "\$(dirname "\$0")" && pwd)"
export NO_PROXY=127.0.0.1,localhost
# Vite 在线时连本地开发服务器；未启动时自动回退内嵌静态资源，避免直接退出
for i in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS --max-time 0.3 "$DEV_URL" >/dev/null 2>&1; then
    export FRONTEND_DEVSERVER_URL="$DEV_URL"
    break
  fi
  sleep 0.3
done
exec "\$DIR/Askable" "\$@"
EOF
  chmod +x "$LAUNCHER"
  xattr -cr "$APP_DIR" 2>/dev/null || true
  LSREG="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  if [ -x "$LSREG" ]; then
    "$LSREG" -u /tmp/Askable.app 2>/dev/null || true
    "$LSREG" -f "$APP_DIR" 2>/dev/null || true
  fi
}

startApp() {
  ensureVite || return 1
  ensureAppBundle
  if ! go build -o "$BIN" .; then
    echo "[dev] Go 编译失败，修好后再改动文件即可重试"
    APP_PID=""
    return 1
  fi
  chmod +x "$BIN" "$LAUNCHER"
  # 先清掉旧实例，再 open
  pkill -f "$APP_DIR/Contents/MacOS/Askable" 2>/dev/null || true
  sleep 0.2
  open "$APP_DIR"
  APP_PID=""
  for _ in $(seq 1 40); do
    APP_PID="$(pgrep -n -f "$APP_DIR/Contents/MacOS/Askable" 2>/dev/null || true)"
    [ -n "$APP_PID" ] && break
    sleep 0.2
  done
  if [ -n "$APP_PID" ]; then
    echo "[dev] 应用已启动 (pid=$APP_PID)，前端热更新依赖 Vite :$PORT"
  else
    echo "[dev] 启动失败：未找到 Askable 进程"
    return 1
  fi
}

echo "[dev] 准备 Vite…"
startVite || exit 1

echo "[dev] 首次编译并启动应用…"
startApp || exit 1

LAST_HASH="$(goHash)"
while [ "$STOP" = "0" ]; do
  sleep 1
  # Vite 挂了就拉起（不杀 App；Wails 已连上时通常还能撑，新开/重载需要 Vite）
  if ! viteListening; then
    echo "[dev] Vite 已退出，自动重启…"
    startVite || true
  fi

  CUR_HASH="$(goHash)"
  if [ "$CUR_HASH" != "$LAST_HASH" ]; then
    LAST_HASH="$CUR_HASH"
    sleep 0.2
    echo "[dev] 检测到 Go 改动，重启应用"
    if [ -n "$APP_PID" ]; then
      kill "$APP_PID" 2>/dev/null || true
      wait "$APP_PID" 2>/dev/null || true
    fi
    pkill -f "$APP_DIR/Contents/MacOS/Askable" 2>/dev/null || true
    sleep 0.3
    startApp || true
  elif [ -n "$APP_PID" ] && ! kill -0 "$APP_PID" 2>/dev/null; then
    echo "[dev] 应用已退出，按 Ctrl+C 结束；改动 Go 文件可重新拉起"
    APP_PID=""
  fi
done
