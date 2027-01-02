import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getAppConfigJsonPath,
  getAppDataJsonPath,
  normalizeServerAgentConfig,
  readAppConfigJson,
  readAppDataJson,
  writeAppConfigJson,
  writeAppDataJson,
} from './src/server/appConfig.ts';
import { createPathSecurityGuard } from './src/server/pathSecurity.ts';
import { runWebScan } from './src/server/webScan.ts';
import { createFsRouter } from './src/server/fsRoutes.ts';
import { createTerminalShellManager } from './src/server/terminalShellManager.ts';
import { createTerminalRouter } from './src/server/terminalRoutes.ts';
import { createPythonRouter } from './src/server/pythonRoutes.ts';
import { createAiRouter } from './src/server/aiRoutes.ts';
import { createSystemRouter } from './src/server/systemRoutes.ts';
import { createDbRouter } from './src/server/dbRoutes.ts';
import { createAgentSessionRouter } from './src/server/agentSessionRoutes.ts';
import { createLspRouter } from './src/server/lspRoutes.ts';
import { createProductionStaticRouter } from './src/server/staticHandler.ts';
import {
  createApiOriginGuard,
  createApiRateLimiter,
  jsonBodyErrorHandler,
  securityHeadersMiddleware,
} from './src/server/securityHeaders.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware());
  app.use('/api', createApiOriginGuard());
  app.use('/api', createApiRateLimiter());

  const defaultJsonParser = express.json({ limit: '4mb' });
  const aiJsonParser = express.json({ limit: '10mb' });
  const binaryJsonParser = express.json({ limit: '25mb' });
  app.use((req, res, next) => {
    if (req.path === '/api/fs/write-binary') return binaryJsonParser(req, res, next);
    if (req.path === '/api/ai' || req.path === '/api/ai/stream') return aiJsonParser(req, res, next);
    return defaultJsonParser(req, res, next);
  });
  app.use(jsonBodyErrorHandler);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: 'mindforge-web' });
  });

  const {
    registerWorkspaceRoot,
    resolveConfinedPath,
    isPathInsideRoot,
    isValidPythonBin,
    fetchWithSafeRedirects,
  } = createPathSecurityGuard();

  const shellManager = createTerminalShellManager();

  // Modular API routers
  app.use(createFsRouter({ registerWorkspaceRoot, resolveConfinedPath }));
  app.use(createTerminalRouter(shellManager));
  app.use(createPythonRouter({ resolveConfinedPath, isValidPythonBin }));
  app.use(
    createSystemRouter({
      baseDir: __dirname,
      fetchWithSafeRedirects,
      runWebScan,
      isPathInsideRoot,
      resolveConfinedPath,
      getAppConfigJsonPath,
      readAppConfigJson,
      writeAppConfigJson,
      getAppDataJsonPath,
      readAppDataJson,
      writeAppDataJson,
      normalizeServerAgentConfig,
    })
  );
  app.use(createAiRouter());
  app.use(createDbRouter(__dirname));
  app.use(createAgentSessionRouter(path.join(__dirname, 'brain')));
  app.use(createLspRouter());

  // Frontend dev server middleware or production static assets
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(await createProductionStaticRouter(distDir));
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`MINDFORGE web server running at http://${HOST}:${PORT}`);
  });
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the existing server or set PORT=<port>.`);
    } else {
      console.error('Server listen error:', err.message);
    }
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
