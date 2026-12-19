import { defineConfig, loadEnv, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import { allowsProxyRequest } from './proxy-routes.ts'

function requireEnv(env: Record<string, string>, name: string) {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Defina ${name} no ambiente ou no arquivo .env.`)
  return value
}

export default defineConfig(({ command, mode, isPreview }) => {
  const plugins = [react()]
  if (command === 'build') {
    return { plugins, build: { license: { fileName: 'THIRD-PARTY-LICENSES.txt' } } }
  }

  const env = loadEnv(mode, process.cwd(), ['CHATGO_', 'RESTGO_URL'])
  const target = requireEnv(env, 'RESTGO_URL')
  if (!/^https?:\/\//i.test(target) || !URL.canParse(target)) {
    throw new Error('RESTGO_URL deve ser uma URL HTTP ou HTTPS válida.')
  }
  const upstream = new URL(target)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(upstream.hostname)

  const host = requireEnv(env, 'CHATGO_HOST')
  const portKey = isPreview ? 'CHATGO_PREVIEW_PORT' : 'CHATGO_PORT'
  const port = Number(requireEnv(env, portKey))
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${portKey} deve ser uma porta inteira entre 1 e 65535.`)
  }

  const proxy: Record<string, ProxyOptions> = {
    '^/api/': {
      target,
      changeOrigin: upstream.protocol === 'https:' || !loopback,
      ws: true,
      bypass(req) {
        const path = (req.url ?? '').split('?', 1)[0].slice('/api'.length)
        if (!allowsProxyRequest(req.method ?? '', path) || (req.headers.upgrade && path !== '/realtime')) return false
      },
      rewrite: path => path.replace(/^\/api/, ''),
    },
  }

  const options = { host, port, strictPort: true, proxy }
  return isPreview ? { plugins, preview: options } : { plugins, server: options }
})

