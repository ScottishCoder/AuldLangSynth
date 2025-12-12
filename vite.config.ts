import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { createServer as createReverseEngineeringServer } from './server/index.ts';

function reverseEngineeringPlugin(): Plugin {
  return {
    name: 'reverse-engineering-backend',
    apply: 'serve',
    configureServer(server) {
      const app = createReverseEngineeringServer();
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? '';
        if (
          url.startsWith('/api/reverse-engineer') ||
          url.startsWith('/api/scrape') ||
          url.startsWith('/api/audio') ||
          url.startsWith('/onnx_hf')
        ) {
          return (app as any)(req, res, next);
        }
        return next();
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    react({
      jsxRuntime: 'classic' // 👈 prevents plugin from injecting its own copy
    }),
    ...(command === 'serve' ? [reverseEngineeringPlugin()] : []),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname)
    },
    dedupe: [
      'react',
      'react-dom',
      '@codemirror/state',
      '@codemirror/view',
      '@codemirror/lang-json',
      '@codemirror/basic-setup'
    ]
  },
  build: {
    target: "esnext",
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      // External libraries are no longer needed for a standalone app build
    }
  }
}));
