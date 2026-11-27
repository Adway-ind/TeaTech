import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const api = 'http://localhost:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true, // reachable from phones on the same Wi-Fi for QR testing
    port: 5173,
    proxy: {
      '/api': { target: api, xfwd: true },
      '/uploads': { target: api },
      '/socket.io': { target: api, ws: true, xfwd: true },
    },
  },
});
