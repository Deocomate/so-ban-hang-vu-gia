import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apiUrl = process.env.API_URL || `http://localhost:${process.env.PORT || 3000}`;
const webDir = path.dirname(fileURLToPath(import.meta.url));
const serverSrc = path.resolve(webDir, '../server/src');

// Báo giá đồ thờ (trang do-tho.html): mã gốc chia thành các phần dùng chung một phạm vi trong src/altar/parts.
// Nối các phần theo thứ tự PARTS khai trong src/altar/app.js thành một module rồi gọi boot().
const altarEntry = path.resolve(webDir, 'src/altar/app.js');
const altarParts = () => ({
  name: 'altar-parts',
  load(id) {
    if (path.resolve(id.split('?')[0]) !== altarEntry) return null;
    const names = JSON.parse(/PARTS = (\[[^\]]*\])/.exec(fs.readFileSync(altarEntry, 'utf8'))[1].replace(/'/g, '"'));
    const files = names.map((n) => path.resolve(webDir, 'src/altar/parts', `${n}.js`));
    files.forEach((f) => this.addWatchFile(f));
    const code = files.map((f) => `// ---------- parts/${path.basename(f)} ----------\n${fs.readFileSync(f, 'utf8')}`);
    return `${code.join('\n')}\nboot();\n`;
  },
});

// Sửa mã máy chủ: chờ API khởi động lại xong rồi tải lại trang đang mở (mã giao diện đã có sẵn cập nhật tức thời của Vite)
const reloadOnServerChange = () => ({
  name: 'reload-on-server-change',
  configureServer(server) {
    let timer;
    server.watcher.add(serverSrc);
    server.watcher.on('change', (file) => {
      if (!path.resolve(file).startsWith(serverSrc)) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        for (let i = 0; i < 20; i++) {
          const ok = await fetch(`${apiUrl}/api/health`).then((r) => r.ok, () => false);
          if (ok) { server.ws.send({ type: 'full-reload' }); return; }
          await new Promise((r) => setTimeout(r, 500));
        }
      }, 800);
    });
  },
});

// Giao diện gọi API cùng tên miền (/api). Khi chạy dev, Vite chuyển /api sang máy chủ API ở cổng 3000.
export default defineConfig({
  plugins: [react(), reloadOnServerChange(), altarParts()],
  base: './',
  server: { port: Number(process.env.WEB_PORT || 5173), strictPort: true, proxy: { '/api': apiUrl } },
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    // Hai trang: sổ bán hàng (index.html) và báo giá đồ thờ nhúng trong sổ (do-tho.html)
    rollupOptions: { input: { main: path.resolve(webDir, 'index.html'), altar: path.resolve(webDir, 'do-tho.html') } },
  },
});
