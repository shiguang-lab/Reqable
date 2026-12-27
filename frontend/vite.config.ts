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
    chunkSizeWarningLimit: 900,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'codemirror-vendor', test: /node_modules[\\/](@codemirror|codemirror)[\\/]/, priority: 30 },
            { name: 'mui-vendor', test: /node_modules[\\/](@mui|@emotion)[\\/]/, priority: 25 },
            { name: 'icons-vendor', test: /node_modules[\\/]lucide-react[\\/]/, priority: 20 },
            { name: 'table-vendor', test: /node_modules[\\/]@tanstack[\\/]/, priority: 20 },
            { name: 'react-vendor', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 20 },
            { name: 'devtools-modals', test: /src[\\/]components[\\/]devtools[\\/].*(Modal|Modals|SettingsWindow)\.tsx$/, priority: 10 },
          ],
        },
      },
    },
  },
});
