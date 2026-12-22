import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// The installed app's name and colours, shared by both manifests below.
const appManifest = {
  name: 'CuTe Learning',
  short_name: 'CuTe',
  description: 'The Curious Team Learning Platform',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#f8fafc',
  theme_color: '#ffffff',
  lang: 'en',
};

const png = (src, size, purpose) => ({ src, sizes: `${size}x${size}`, type: 'image/png', purpose });

// Windows, Linux, Android and ChromeOS. Windows shows the "any" icons as drawn, so they fill the whole
// image; Android and ChromeOS cut the "maskable" ones to their own shape.
const defaultIcons = [
  ...[16, 24, 32, 48, 64, 128, 192, 256, 512, 1024].map((size) => png(`/icons/app-icon-v3-${size}.png`, size, 'any')),
  ...[192, 512, 1024].map((size) => png(`/icons/maskable-${size}.png`, size, 'maskable')),
];

// Macs. Chrome on a Mac uses maskable icons whenever the manifest lists any and puts them in the Dock
// as they are, so this list has none: only icons already drawn on Apple's icon grid.
const macIcons = [16, 32, 64, 128, 256, 512, 1024].map((size) => png(`/icons/mac-app-icon-v3-${size}.png`, size, 'any'));

// Serves /manifest-mac.webmanifest (index.html points Macs to it) in dev and writes it into the build.
function macManifest() {
  const json = JSON.stringify({ ...appManifest, icons: macIcons });
  return {
    name: 'cute-mac-manifest',
    configureServer(server) {
      server.middlewares.use('/manifest-mac.webmanifest', (req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(json);
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest-mac.webmanifest', source: json });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    macManifest(),
    // 🚨 The Updated PWA Plugin configuration
    VitePWA({
      strategies: 'injectManifest', // Tells Vite: "I have my own Service Worker!"
      srcDir: 'src',                // Look in the 'src' folder
      filename: 'sw.js',            // The file is named 'sw.js'
      registerType: 'autoUpdate', 
      includeAssets: ['favicon.png', 'icons/*.png'], 

      // Icons are drawn by scripts/generate-app-icons.mjs, which explains each set.
      manifest: { ...appManifest, icons: defaultIcons },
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