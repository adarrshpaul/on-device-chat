import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import pkg from './package.json' with { type: 'json' };

/** Minifying removes these comments. Without them webpack rewrites `import(url)` and the AI libraries cannot load. */
const keepRuntimeImports = {
  name: 'keep-runtime-imports',
  enforce: 'post' as const,
  generateBundle(_options: unknown, bundle: Record<string, any>) {
    for (const chunk of Object.values(bundle)) {
      if (chunk.type === 'chunk') chunk.code = chunk.code.replace(/\bimport\(\s*(?:\/\*[^*]*\*\/\s*)*([A-Za-z_$][\w$]*)\s*\)/g, 'import(/* webpackIgnore: true */ /* @vite-ignore */ $1)');
    }
  }
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), keepRuntimeImports],
  define: { __EO_VERSION__: JSON.stringify(pkg.version) },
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
        'react-dom/client'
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
