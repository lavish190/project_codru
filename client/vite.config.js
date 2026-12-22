import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // 🚨 The Updated PWA Plugin configuration
    VitePWA({
      strategies: 'injectManifest', // Tells Vite: "I have my own Service Worker!"
      srcDir: 'src',                // Look in the 'src' folder
      filename: 'sw.js',            // The file is named 'sw.js'
      registerType: 'autoUpdate', 
      includeAssets: ['favicon.png', 'icons/*.png'], 

      manifest: {
        name: 'CuTe Learning',
        short_name: 'CuTe',
        description: 'The Curious Team Learning Platform',
        theme_color: '#ffffff',
        background_color: '#f8fafc',
        display: 'standalone',
        // "any" icons follow Apple's grid (rounded square with padding) so macOS 26 shows them full size
        // instead of shrinking them into a grey box; "maskable" ones are full-bleed for Android/Chrome masks.
        icons: [
          { src: '/favicon.png', sizes: '64x64', type: 'image/png' },
          { src: '/icons/app-icon-v2-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/app-icon-v2-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/app-icon-v2-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-1024.png', sizes: '1024x1024', type: 'image/png', purpose: 'maskable' }
        ]
      },
      // 🚨 Renamed from 'workbox' to 'injectManifest'
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
        // public/image holds old large pictures (about 7 MB) the app no longer shows.
        // Kept online in case an old email links to them, but not pre-downloaded by every phone.
        globIgnores: ['image/**'],
        maximumFileSizeToCacheInBytes: 10000000
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 10000000, // 10 MB
      },
      devOptions: {
        enabled: true, 
        type: 'module' // 🚨 Crucial for custom Service Workers in Dev mode!
      }
    })
  ],
  server: {
    proxy: {
      "/api": {
        target: "https://codru-server.vercel.app/api",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""), 
        secure: true,
      },
    },
  },
  base: '/',
});