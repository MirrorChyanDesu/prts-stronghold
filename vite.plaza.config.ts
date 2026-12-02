// 青逝痕 Tenkinoko 制作
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const ROOT_DIR = import.meta.dirname;
const STRONGHOLD_MANIFEST = JSON.parse(
  fs.readFileSync(path.resolve(ROOT_DIR, 'products/stronghold/product.json'), 'utf8'),
);

function plazaPagesPlugin(): Plugin {
  const iconSource = path.resolve(ROOT_DIR, 'products/stronghold/public', STRONGHOLD_MANIFEST.faviconFile);
  const outDir = path.resolve(ROOT_DIR, 'dist-plaza');

  return {
    name: 'prts-plaza-pages',
    writeBundle() {
      // Promote plaza.html -> index.html for Cloudflare Pages root serving
      const plazaHtml = path.join(outDir, 'plaza.html');
      const indexHtml = path.join(outDir, 'index.html');
      if (fs.existsSync(plazaHtml)) {
        fs.renameSync(plazaHtml, indexHtml);
      }
      if (fs.existsSync(iconSource)) {
        fs.copyFileSync(iconSource, path.join(outDir, STRONGHOLD_MANIFEST.faviconFile));
      }
      fs.writeFileSync(
        path.join(outDir, '_headers'),
        '/\n  Cache-Control: no-store, no-cache, must-revalidate\n/index.html\n  Cache-Control: no-store, no-cache, must-revalidate\n/plaza\n  Cache-Control: no-store, no-cache, must-revalidate\n/workshop\n  Cache-Control: no-store, no-cache, must-revalidate\n/wiki\n  Cache-Control: no-store, no-cache, must-revalidate\n/comp/*\n  Cache-Control: no-store, no-cache, must-revalidate\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n',
        'utf8',
      );

      // Strip desktop-only heavy audio/BGM assets from public web bundle (keep bonds & boss-routes)
      const allowedPublicDirs = new Set(['avatars', 'bonds', 'strategies', 'battlefields', 'boss-routes', 'aistudio', 'fonts']);
      const assetsDir = path.join(outDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        for (const entry of fs.readdirSync(assetsDir, { withFileTypes: true })) {
          if (entry.isDirectory() && !allowedPublicDirs.has(entry.name)) {
            fs.rmSync(path.join(assetsDir, entry.name), { recursive: true, force: true });
          }
        }
      }
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), plazaPagesPlugin()],
  define: {
    __PRODUCT_MODE__: JSON.stringify('full'),
    __PRODUCT_BRAND__: JSON.stringify({
      id: STRONGHOLD_MANIFEST.id,
      mode: STRONGHOLD_MANIFEST.mode,
      name: STRONGHOLD_MANIFEST.name,
      shortName: STRONGHOLD_MANIFEST.shortName,
      codename: STRONGHOLD_MANIFEST.codename,
      windowTitle: 'PRTS Stronghold · 卫戍协议阵容广场',
      faviconFile: STRONGHOLD_MANIFEST.faviconFile,
      defaultAlwaysOnTop: false,
      reportBrand: STRONGHOLD_MANIFEST.reportBrand,
    }),
  },
  resolve: {
    alias: {
      '@': path.resolve(ROOT_DIR, '.'),
    },
  },
  build: {
    outDir: 'dist-plaza',
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(ROOT_DIR, 'plaza.html'),
    },
  },
});
