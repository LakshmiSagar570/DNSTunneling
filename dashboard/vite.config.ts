import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  root: "/home/sagar/DNSTunneling/dashboard",
  cacheDir: "/tmp/vite-dns-cache",
  server: {
    host: "0.0.0.0",
    port: 5173,
  },
  build: {
    sourcemap: false,
    minify: 'terser',
    terserOptions: {
      compress: { drop_console: true, drop_debugger: true },
    },
  },
})