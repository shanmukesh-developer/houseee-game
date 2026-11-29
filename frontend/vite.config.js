import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

// HTTPS in dev lets phones on the same Wi-Fi use the mic (voice chat).
// Set NO_SSL=1 for plain http (local preview).
export default defineConfig({
  plugins: [react(), ...(process.env.NO_SSL ? [] : [basicSsl()])],
  server: {
    host: true
  },
  build: {
    chunkSizeWarningLimit: 900
  }
})
