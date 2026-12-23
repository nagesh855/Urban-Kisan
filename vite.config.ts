
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const copyAssetsPlugin: Plugin = {
  name: 'copy-unbundled-src-assets',
  apply: 'build',
  closeBundle() {
    const distDir = path.resolve(__dirname, 'dist');
    const srcAssets = path.resolve(__dirname, 'src/assets');
    const distAssets = path.resolve(distDir, 'src/assets');

    if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
      fs.cpSync(srcAssets, distAssets, {
        recursive: true,
        force: true,
      });
    }
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    copyAssetsPlugin,
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  // Pre-bundled at start-up: the location map loads Leaflet lazily, and a dependency
  // found only at that moment makes Vite re-optimize and reload the page mid-click.
  optimizeDeps: {
    include: ['leaflet'],
  },
  server: {
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: {
      ignored: ['**/dist/**', '**/node_modules/**'],
    },
  },
});
