// Configure React and serve both run modes over HTTPS
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export default defineConfig(({ mode }) => {
  const isDocker = process.env.WELLNESSAI_DOCKER === 'true'
  const env = loadEnv(mode, resolve(process.cwd(), '..'), 'BACKEND_URL')
  // Docker mounts its certificate; manual runs use the generated local files
  const tlsDir = isDocker ? '/certs' : resolve(process.cwd(), '..', '.local', 'certs')
  const localBackendUrl = process.env.BACKEND_URL || env.BACKEND_URL || 'https://localhost:8000'

  return {
    plugins: [
      react(),
      {
        name: 'wellnessai-ready-message',
        // Print one clear, colored URL after the frontend starts listening
        configureServer(server) {
          server.httpServer?.once('listening', () => {
            const url = 'https://localhost:' + server.config.server.port + '/'
            console.log('\x1b[1;32mWellnessAI Frontend ready — open ' + url + '\x1b[0m')
          })
        },
      },
    ],
    server: {
      host: isDocker ? '0.0.0.0' : '127.0.0.1',
      port: 5173,
      strictPort: true,
      https: {
        key: readFileSync(resolve(tlsDir, 'localhost.key'), 'utf8'),
        cert: readFileSync(resolve(tlsDir, 'localhost.crt'), 'utf8'),
      },
      proxy: {
        '/api': {
          target: isDocker ? process.env.BACKEND_URL || 'https://backend:8000' : localBackendUrl,
          changeOrigin: true,
          secure: true,
          ca: readFileSync(resolve(tlsDir, 'localhost.crt'), 'utf8'),
        },
      },
    },
  }
})
