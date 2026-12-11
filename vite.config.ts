import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      cacheDir: '/tmp/vite-reach-cache',
      server: {
        port: parseInt(env.PORT || '3000'),
        host: '0.0.0.0',
      },
      plugins: [react()],
      // Never inline API keys into the browser bundle. Gemini calls go
      // through the Python server (server_py), which holds the key.
      define: {
        'process.env.API_KEY': 'undefined',
        'process.env.GEMINI_API_KEY': 'undefined'
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, './src'),
        }
      }
    };
});
