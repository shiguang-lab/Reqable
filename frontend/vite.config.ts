import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Wails 的 dev 代理固定走 tcp4，绑定 127.0.0.1；
    // hmr.host 让 WebView 直接连 127.0.0.1:3005 的 ws，
    // 绕开 wails:// 自定义协议（AssetServer 不支持 WebSocket）。
    host: '127.0.0.1',
    port: 3005,
    strictPort: true,
    hmr: { host: '127.0.0.1', port: 3005 },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
