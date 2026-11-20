// Configure React and expose Vite to the Docker port mapping
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => {
  const isDocker = process.env.WELLNESSAI_DOCKER === 'true'
  const env = loadEnv(mode, resolve(process.cwd(), '..'), 'BACKEND_URL')
  const localBackendUrl = (process.env.BACKEND_URL || env.BACKEND_URL || 'http://localhost:8000').replace('https://localhost', 'http://localhost')

  return {
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      https: isDocker ? {
        key: readFileSync('/certs/localhost.key', 'utf8'),
        cert: readFileSync('/certs/localhost.crt', 'utf8'),
      } : undefined,
      proxy: {
        '/api': {
          target: isDocker ? process.env.BACKEND_URL || 'https://backend:8000' : localBackendUrl,
          changeOrigin: true,
          secure: isDocker,
          ...(isDocker ? { ca: readFileSync('/certs/localhost.crt', 'utf8') } : {}),
        },
      },
    },
  }
})
