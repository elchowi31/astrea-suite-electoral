import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {offlineAppPlugin} from './buildOfflineApp';

export default defineConfig(() => {
  return {
    plugins: [react(),tailwindcss(),offlineAppPlugin(),{
      name:'public-draw-page',
      configureServer(server){
        server.middlewares.use((req,_res,next)=>{
          if(/^\/sorteos(?:[/?]|$)/.test(req.url||''))req.url='/sorteos.html';
          next();
        });
      },
    }],
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || '')
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        // /instalar es una página pública y liviana, separada de la app principal.
        input: { sorteos: path.resolve(__dirname, 'sorteos.html'), main: path.resolve(__dirname, 'index.html'), instalar: path.resolve(__dirname, 'instalar.html') },
        output: {
          manualChunks(id) {
            if (id.includes('commonjsHelpers')) return 'cjs-helpers';
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/xlsx/')) return 'spreadsheet-import';
            // La página /instalar solo necesita el generador de QR, sin React ni el resto de la app.
            if (id.includes('/qrcode/') || id.includes('/dijkstrajs/')) return 'qrcode';
            if (id.includes('firebase')) return 'firebase';
            if (id.includes('recharts')) return 'charts';
            if (id.includes('@vis.gl/react-google-maps')) return 'maps';
            if (id.includes('/leaflet/')) return 'satellite';
            if (id.includes('lucide-react')) return 'icons';
            if (id.includes('motion')) return 'motion';
            if (id.includes('react-dom') || id.includes('react/') || id.includes('scheduler')) return 'react';
            return 'vendor';
          },
        },
      },
    },
  };
});
