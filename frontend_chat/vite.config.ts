import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(() => ({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      // forward API calls to local backend during development
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  // Enable CSS Modules with short hashed class names in production builds.
  build: {
    chunkSizeWarningLimit: 1000, // tăng từ 500kB lên 1000kB
  }
}))
