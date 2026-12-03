import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import serveQuotes from './api/quotes.ts'

export default defineConfig({
  plugins: [
    vue(),
    {
      name: 'market-closing-quotes',
      configureServer(server) {
        server.middlewares.use('/api/quotes', (request, response, next) => {
          if (request.url !== '/' && request.url !== '') return next()
          void serveQuotes(request, response)
        })
      },
    },
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
})
