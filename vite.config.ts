import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The browser calls /api/*, and Vite forwards it to the AgentCore agent.
// This avoids CORS: the browser only ever talks to the Vite dev server.
const AGENT_URL = process.env.AGENT_URL ?? 'http://localhost:8080'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: AGENT_URL,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
