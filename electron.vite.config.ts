import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

/**
 * electron-vite configuration for obox
 * Follows the official electron-vite directory convention:
 *  - src/main/index.ts      -> Electron Main Process
 *  - src/preload/index.ts   -> Electron Preload Bridge
 *  - src/renderer/          -> React + Tailwind CSS Renderer
 *
 * When running under electron-vite CLI (`npx electron-vite dev` / `npx electron-vite build`),
 * `defineConfig` from `electron-vite` accepts this exact configuration object.
 */
export default {
  main: {
    resolve: {
      alias: [
        {
          find: /^fflate$/,
          replacement: resolve(__dirname, 'node_modules/fflate/esm/browser.js'),
        },
      ],
    },
    build: {
      target: 'node22',
      sourcemap: false,
      minify: 'esbuild',
      externalizeDeps: false,
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
        },
        output: {
          format: 'es',
          entryFileNames: '[name].js',
        },
      },
    },
  },
  preload: {
    build: {
      target: 'node22',
      sourcemap: false,
      minify: 'esbuild',
      externalizeDeps: false,
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
        },
      },
    },
  },
  renderer: {
    base: './',
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer/src'),
        '@extensions': resolve(__dirname, 'extensions'),
        '@obox/api': resolve(__dirname, 'src/renderer/src/api/index.ts'),
      },
    },
    plugins: [react(), tailwindcss()],
    build: {
      target: 'es2022',
      sourcemap: false,
      minify: 'esbuild',
      cssMinify: true,
      reportCompressedSize: false,
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html'),
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'lucide-icons';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      port: 3000,
    },
  },
};
