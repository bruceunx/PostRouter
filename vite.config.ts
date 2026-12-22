import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {buildZipBuffer, type ZipEntry} from './shared/zip';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'package-chrome-extension-zip',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const extDir = path.resolve(__dirname, 'extension');
          if (!fs.existsSync(distDir) || !fs.existsSync(extDir)) {
            return;
          }
          const entries: ZipEntry[] = [];
          const walk = (dir: string, prefix = '') => {
            for (const dirent of fs.readdirSync(dir, {withFileTypes: true})) {
              const full = path.join(dir, dirent.name);
              const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name;
              if (dirent.isDirectory()) {
                walk(full, rel);
              } else if (dirent.isFile()) {
                entries.push({
                  name: `postrouter-extension/${rel}`,
                  data: new Uint8Array(fs.readFileSync(full)),
                });
              }
            }
          };
          walk(extDir);
          fs.writeFileSync(
            path.resolve(distDir, 'postrouter-extension.zip'),
            buildZipBuffer(entries)
          );
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        '@tanstack/react-router',
        '@tanstack/react-query',
        '@tanstack/react-table',
        '@tanstack/react-form',
        'zod',
        'date-fns',
      ],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
