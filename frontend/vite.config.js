import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// HTTPS in dev lets phones on the same Wi-Fi use the mic (voice chat).
// Set NO_SSL=1 for plain http (local preview).
export default defineConfig({
  plugins: [react(), ...(process.env.NO_SSL ? [] : [basicSsl()])],
  server: {
    host: true,
    // native build outputs are not app source: don't reload the page while an APK builds
    watch: { ignored: ['**/android/**', '**/ios/**'] }
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-router-dom'],
          'motion-vendor': ['framer-motion'],
          'icons-vendor': ['lucide-react'],
          'socket-vendor': ['socket.io-client']
        }
      }
    }
  }
})
