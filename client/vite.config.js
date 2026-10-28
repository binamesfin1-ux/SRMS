import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// One origin for everything. The browser always talks to Vite (localhost, a LAN
// IP or a tunnel host); Vite forwards the API, uploaded files and the realtime
// socket to the Express server. That is what lets a single ngrok URL serve the
// whole app: no second tunnel, no absolute backend host, no mixed-content block.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const target = (process.env.VITE_PROXY_TARGET || env.VITE_PROXY_TARGET || 'http://localhost:8080').trim()

  // Narrow allow-list, never `true`. A comma-separated NGROK_HOST covers one or
  // more tunnel names; localhost stays available for local development.
  const tunnelHosts = (process.env.NGROK_HOST || env.NGROK_HOST || '')
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean)

  return {
    plugins: [react()],
    server: {
      allowedHosts: ['localhost', '127.0.0.1', ...tunnelHosts],
      proxy: {
        // REST + SSE (auth, exams, AI/bnexus streaming, ...).
        '/api': { target, changeOrigin: true },
        // Uploaded files are served by the API server, not Vite.
        '/uploads': { target, changeOrigin: true },
        // Realtime hub (chat, exam live, calls). The server accepts any path.
        '/ws': { target, changeOrigin: true, ws: true },
      },
    },
  }
})
