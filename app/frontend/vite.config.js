import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** Squeezes scripts and styles as small as possible once, here, instead of quickly on every visit. */
const squeeze = {
  name: 'squeeze', apply: 'build',
  async writeBundle({ dir }) {
    const assets = path.join(dir, 'assets');
    await Promise.all((await readdir(assets)).filter((f) => /\.(js|css)$/.test(f)).map(async (f) => writeFile(path.join(assets, `${f}.br`), await promisify(brotliCompress)(await readFile(path.join(assets, f))))));
  },
};

export default defineConfig({
  plugins: [react(), squeeze],
  build: { rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom', 'react-router-dom'], katex: ['katex'] } } } },
  server: { port: 5173, strictPort: true, proxy: { '/api': process.env.API_URL || 'http://127.0.0.1:5050' } },
});
