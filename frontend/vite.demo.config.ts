import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Demo application build for Cloudflare Pages (agent.paulcreates.online)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      // EntityDB imports @xenova/transformers and starts a model download at import time.
      // The shim keeps it a vector store only (see src/shims/xenova-transformers-shim.ts).
      '@xenova/transformers': fileURLToPath(new URL('./src/shims/xenova-transformers-shim.ts', import.meta.url)),
    },
  },
  build: {
    outDir: 'docs',
    emptyOutDir: true,
  },
});
