import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/socket.io': { target: 'http://localhost:3000', ws: true },
      '/voice': 'http://localhost:3000',
      '/avatars': 'http://localhost:3000',
      '/music': 'http://localhost:3000',
      '/backgrounds': 'http://localhost:3000',
      '/sound-uploads': 'http://localhost:3000',
    },
  },
});
