// Configure React and expose Vite to the Docker port mapping
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    https: {
      key: readFileSync('/certs/localhost.key'),
      cert: readFileSync('/certs/localhost.crt'),
    },
    proxy: {
      '/api': {
        target: 'https://backend:8000',
        changeOrigin: true,
        secure: true,
        ca: readFileSync('/certs/localhost.crt'),
      },
    },
  },
})
