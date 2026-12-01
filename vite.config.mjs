import path from 'node:path';
import { fileURLToPath } from 'node:url';

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT = '3000' } = loadEnv(mode, here, '');

  return {
    // The React app lives in client/; Express serves the result from public/,
    // which is why `npm run build` writes there and `public/` is git-ignored.
    root: path.join(here, 'client'),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': path.join(here, 'client', 'src') },
    },
    build: {
      outDir: path.join(here, 'public'),
      emptyOutDir: true,
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      // `npm run dev` runs Vite and Express side by side: pages come from Vite
      // with hot reload, API calls are forwarded to Express.
      proxy: { '/api': `http://127.0.0.1:${PORT}` },
    },
  };
});
