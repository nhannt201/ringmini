import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => ({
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
  css: {
    modules: {
      // Use readable names during development, short hashes in production
      generateScopedName: mode === 'production' ? '[hash:base64:6]' : '[name]__[local]'
    }
  },
  build: {
    chunkSizeWarningLimit: 1000, // tăng từ 500kB lên 1000kB
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            return 'vendor'; // tất cả package từ node_modules vào chunk vendor
          }
        }
      }
    }
  }
}))
