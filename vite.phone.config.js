import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * Dev server for testing on a phone over the home Wi-Fi.
 *
 * Android Chrome only gives a web page the device location on a secure
 * (https) address or on localhost. A plain http://192.168.x.x address is
 * "insecure", so the browser refuses geolocation there. This config serves
 * the same app over https on the LAN, and keeps the /api proxy so the phone
 * talks to the Spring Boot server on this computer.
 *
 * Run ./scripts/dev-cert.sh once first (it writes .cert/dev-cert.pem).
 */
const certPath = (name) => fileURLToPath(new URL(`.cert/${name}`, import.meta.url))

export default defineConfig({
  plugins: [react()],
  server: {
    // 5174 leaves the desktop server on 5173 free, so both can run at once.
    port: 5174,
    strictPort: true,
    // Listen on every network card so the phone can reach this computer.
    host: '0.0.0.0',
    https: {
      key: readFileSync(certPath('dev-key.pem')),
      cert: readFileSync(certPath('dev-cert.pem')),
    },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: false,
        // The phone's address (a LAN IP that changes) is not in the backend's
        // CORS allow-list, and the backend would answer 403 to it. This proxy
        // is the trusted local hop, so the browser origin headers are removed
        // here. Every request still needs the normal sign-in token.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyRequest) => {
            proxyRequest.removeHeader('origin')
            proxyRequest.removeHeader('referer')
          })
        },
      },
    },
  },
  preview: {
    port: 4173,
    host: true,
    https: {
      key: readFileSync(certPath('dev-key.pem')),
      cert: readFileSync(certPath('dev-cert.pem')),
    },
  },
})
