import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

const appPackage = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));

export default defineConfig({
  configFile: false,
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __APP_VERSION__: JSON.stringify(appPackage.version),
  },
  base: 'https://edit.baobaooo.com/embed/',
  plugins: [react()],
  publicDir: false,
  build: {
    outDir: resolve(process.cwd(), 'dist/embed'),
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    lib: {
      entry: resolve(process.cwd(), 'src/baoEmbed.tsx'),
      formats: ['es'],
      fileName: () => 'bao-embed.js',
    },
  },
});
