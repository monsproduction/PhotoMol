import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5190, strictPort: true },
  // relative Pfade: die Desktop-App lädt dist/index.html als Datei (file://)
  base: './',
})
