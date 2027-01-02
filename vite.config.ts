import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins:[react()],
  build:{
    rollupOptions:{
      output:{
        // The worker is an ES module, but some production nginx installations
        // serve .mjs as application/octet-stream. Keep its exact contents and
        // fingerprint, using .js so the standard JavaScript MIME mapping works.
        assetFileNames:asset=>asset.names.some(name=>name==='pdf.worker.min.mjs')
          ? 'assets/[name]-[hash].js'
          : 'assets/[name]-[hash][extname]'
      }
    }
  }
});
