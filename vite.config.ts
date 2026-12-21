import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/org-notes/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'favicon.svg',
        'favicon-32.png',
        'apple-touch-icon.png',
        'icon-192.png',
        'icon-512.png',
      ],
      manifest: {
        name: 'Org Notes',
        short_name: 'Notas',
        description: 'Notas Zettelkasten con la intuición de Org-mode',
        lang: 'es',
        start_url: '/org-notes/',
        scope: '/org-notes/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#f6f1e7',
        theme_color: '#f6f1e7',
        icons: [
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallback: '/org-notes/index.html',
        globPatterns: ['**/*.{js,css,html,svg,png,woff,woff2,webmanifest}'],
      },
    }),
  ],
});
