import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// https://vite.dev/config/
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
    lib: {
      entry: 'src/index.ts',
      name: 'Gemma4Agent',
      formats: ['es', 'cjs'],
      fileName: (format) => `index.${format === 'es' ? 'js' : 'cjs'}`
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        '@huggingface/transformers',
        '@mlc-ai/web-llm',
        'lucide-react',
        'marked'
      ],
      output: {
        globals: {
          react: 'React',
          'react-dom': 'ReactDOM'
        }
      }
    }
  }
});
