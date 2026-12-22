import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json' with { type: 'json' };

// Standalone self-contained build for CDN / vanilla HTML <script> embedding
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/main.tsx',
      name: 'OnDeviceChat',
      formats: ['iife'],
      fileName: () => 'on-device-chat.min.js'
    },
    rollupOptions: {
      // React is bundled, so a plain HTML page needs no npm
      output: {
        exports: 'default'
      }
    }
  },
  define: {
    'process.env.NODE_ENV': '"production"',
    '__EO_VERSION__': JSON.stringify(pkg.version)
  }
});
