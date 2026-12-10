import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { authRouter } from './src/server/routes/auth.ts';
import { platformRouter } from './src/server/routes/platform.ts';
import { operationsRouter } from './src/server/routes/operations.ts';
import { financeRouter } from './src/server/routes/finance.ts';
import { buildOpenApiSpec } from './src/server/helpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio iframe hosting
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // OpenAPI 3.0 specification endpoint
  app.get('/api/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'fixflow-api' });
  });

  // Mount API routes
  app.use('/api/auth', authRouter);
  app.use('/api', platformRouter);
  app.use('/api', operationsRouter);
  app.use('/api', financeRouter);

  // JSON 404 fallback for unknown /api routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const isProd = process.env['NODE_ENV'] === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = Number(process.env['PORT'] || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FixFlow full-stack server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FixFlow server:', err);
  process.exit(1);
});
