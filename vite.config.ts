import { defineConfig, loadEnv, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'CHATGO_')
  const proxy: Record<string, ProxyOptions> = {
    '^/api/': {
      target: env.CHATGO_RESTGO_URL || 'http://127.0.0.1:8080',
      ws: true,
      rewrite: path => path.replace(/^\/api/, ''),
    },
  }

  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy },
  }
})

