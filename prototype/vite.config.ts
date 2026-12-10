import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * 两个并行版本共用一套代码：
 *   分步版（默认）      端口 6200，构建到 dist        npm run dev / build / preview
 *   一屏版（--mode one）端口 6201，构建到 dist-one    npm run dev:one / build:one / preview:one
 */
export default defineConfig(({ mode }) => {
  const one = mode === 'one';
  const port = one ? 6201 : 6200;
  return {
    base: './',
    cacheDir: one ? '.vite-cache-one' : '.vite-cache',
    define: { __ONE_PAGE__: JSON.stringify(one) },
    build: { outDir: one ? 'dist-one' : 'dist' },
    server: { host: '127.0.0.1', port, strictPort: true },
    preview: { host: '127.0.0.1', port, strictPort: true },
    plugins: [react()],
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  };
});
