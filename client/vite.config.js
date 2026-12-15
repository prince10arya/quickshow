import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Dev only: point the client at whatever port the server runs on.
// The port is read from server/.env (PORT), the same file the server uses.
// A non-local VITE_BASE_URL in client/.env (e.g. a deployed API) still wins.
const isLocalUrl = (url) => !url || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?\/?$/.test(url)

// Read PORT straight from the file; loadEnv would let a stray PORT in the shell win.
const readServerPort = () => {
  try {
    const text = readFileSync(new URL('../server/.env', import.meta.url), 'utf8')
    return text.match(/^\s*PORT\s*=\s*["']?(\d+)/m)?.[1]
  } catch {
    return undefined
  }
}

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const clientEnv = loadEnv(mode, process.cwd(), 'VITE_')

  const useServerPort = command === 'serve' && isLocalUrl(clientEnv.VITE_BASE_URL)
  const serverPort = process.env.SERVER_PORT || readServerPort() || 3000

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    define: useServerPort
      ? { 'import.meta.env.VITE_BASE_URL': JSON.stringify(`http://localhost:${serverPort}`) }
      : {},
  }
})
