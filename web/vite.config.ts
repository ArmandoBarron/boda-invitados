import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // changeOrigin: false conserva el Host, que el servidor compara con Origin.
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
});
