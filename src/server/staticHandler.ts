/**
 * @file src/server/staticHandler.ts
 * @description Production static asset serving and SPA fallback middleware.
 * Guarantees unknown `/api/*` paths return structured JSON `404` responses rather than
 * being swallowed by `index.html`, and caches `index.html` in memory for low latency.
 * @calledBy server.ts
 */
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function createProductionStaticRouter(distDir: string): Promise<express.Router> {
  const router = express.Router();
  const cachedIndexHtml = await fs.readFile(path.join(distDir, 'index.html'), 'utf-8').catch(() => '');

  router.use(express.static(distDir));
  router.use((req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: `API route not found: ${req.path}` });
      return;
    }
    if (!cachedIndexHtml) {
      res.status(503).send('Production build missing. Run `npm run build` first.');
      return;
    }
    res.setHeader('Content-Type', 'text/html').send(cachedIndexHtml);
  });

  return router;
}
