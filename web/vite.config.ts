import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The standalone preview deliberately contains one script, so it also opens
// from file:// without a module loader or network. The site can cache React.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: './',
  build:
    mode === 'standalone'
      ? { outDir: 'dist/standalone', chunkSizeWarningLimit: 750 }
      : {
          rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom/client'] } } },
        },
}))
