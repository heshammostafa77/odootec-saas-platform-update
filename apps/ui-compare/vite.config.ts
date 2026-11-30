import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import {resolve} from 'node:path';
export default defineConfig({
  base: './',
  plugins: [react(), tailwind()],
  build: {rollupOptions: {input: {index: resolve(__dirname, 'index.html'), antd: resolve(__dirname, 'antd.html'), shadcn: resolve(__dirname, 'shadcn.html'), detailAntd: resolve(__dirname, 'detail-antd.html'), detailShadcn: resolve(__dirname, 'detail-shadcn.html'), detailCarbon: resolve(__dirname, 'detail-carbon.html')}}},
});
