import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The API runs in a local Worker (wrangler dev on 8787) so the app can be
// exercised against real D1 storage while the UI keeps Vite hot reload.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // shadcn/ui components import through the "@/" alias.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts: process.env.PREVIEW_HOST ? [process.env.PREVIEW_HOST] : undefined,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false },
      '/.well-known/freebuff/realtime': { target: 'ws://127.0.0.1:8788', ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // React changes rarely; keeping it in its own file makes deploys cheap
        // for returning visitors.
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
          }
          return undefined
        },
      },
    },
  },
})
