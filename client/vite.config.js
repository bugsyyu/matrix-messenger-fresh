import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root,
  base: './',
  build: {
    outDir: path.resolve(root, '..', 'dist'),
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    proxy: {
      '/ws':       { target: 'ws://localhost:5174', ws: true },
      '/agent':    { target: 'ws://localhost:5174', ws: true },
      '/ontology': { target: 'http://localhost:5174', changeOrigin: true },
      '/health':   { target: 'http://localhost:5174', changeOrigin: true },
      '/api':      { target: 'http://localhost:5174', changeOrigin: true },
    },
  },
});
