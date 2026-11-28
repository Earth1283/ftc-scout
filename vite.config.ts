import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleProxyRequest } from './server/proxyHandler.mjs';
import { handlePitNotesRequest } from './server/pitNotesHandler.mjs';

function ftcScoutBackendProxyPlugin(): Plugin {
  const attachMiddleware = (middlewares: {
    use: (
      fn: (
        req: import('node:http').IncomingMessage,
        res: import('node:http').ServerResponse,
        next: () => void,
      ) => void,
    ) => void;
  }) => {
    middlewares.use((req, res, next) => {
      if (req.url && req.url.startsWith('/api/pit-notes')) {
        void handlePitNotesRequest(req, res);
        return;
      }
      if (req.url && req.url.startsWith('/api/proxy')) {
        void handleProxyRequest(req, res);
        return;
      }
      next();
    });
  };

  return {
    name: 'ftc-scout-backend-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ftcScoutBackendProxyPlugin()],
  server: {
    port: 9005,
    strictPort: true,
    host: '0.0.0.0',
    proxy: {
      '/proxy/first': {
        target: 'https://ftc-api.firstinspires.org',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/first/, ''),
      },
      '/proxy/toa': {
        target: 'https://theorangealliance.org/api',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/toa/, ''),
      },
      '/proxy/openai': {
        target: 'https://api.openai.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/openai/, ''),
      },
      '/proxy/gemini': {
        target: 'https://generativelanguage.googleapis.com',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/proxy\/gemini/, ''),
      },
    },
  },
  preview: {
    port: 9005,
    strictPort: true,
    host: '0.0.0.0',
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
});
