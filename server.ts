import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { registerAgentRoutes } from './server/agent/index.ts';

async function startServer() {
  const app = express();
  const port =
    process.env.NODE_ENV === 'production'
      ? Number(process.env.PORT || 3000)
      : Number(process.env.DEFAULT_APP_PORT || 3000);

  registerAgentRoutes(app);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  const isDev = process.env.NODE_ENV !== 'production' || !fs.existsSync(distDir);

  let vite: {
    middlewares: express.RequestHandler;
    close: () => Promise<void>;
  } | null = null;

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const created = await createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false } : {}),
      },
      appType: 'spa',
    });
    vite = created;
    app.use(created.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });

  const shutdown = () => {
    server.close(() => {
      if (!vite) {
        process.exit(0);
      }
      void vite.close().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
