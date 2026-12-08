import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const backend = { target: 'http://127.0.0.1:8001', changeOrigin: true };
const proxy = {
  '/api/v1': backend,
  '/api/ready': { ...backend, rewrite: () => '/health/ready' },
};

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy },
  preview: { proxy },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'recharts', test: /[\\/]node_modules[\\/]recharts[\\/]/ },
            { name: 'chart-scales', test: /[\\/]node_modules[\\/]victory-vendor[\\/]/ },
            { name: 'chart-motion', test: /[\\/]node_modules[\\/](?:motion|motion-dom|motion-utils|framer-motion)[\\/]/ },
          ],
        },
      },
    },
  },
});
