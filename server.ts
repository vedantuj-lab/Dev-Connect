import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/src/app.ts';
import { getPrismaClient, isDatabaseConfigured } from './server/src/db/prisma.ts';
import { PrismaAuthRepository } from './server/src/repositories/authRepository.ts';
import { PrismaNotificationRepository } from './server/src/repositories/notificationRepository.ts';
import { attachSocketServer } from './server/src/socket/index.ts';
import { createRealtimeNotificationHub } from './server/src/socket/realtimeHub.ts';

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const getClient = () => (isDatabaseConfigured() ? getPrismaClient() : null);
  const authRepo = new PrismaAuthRepository(getClient);
  const notificationRepo = new PrismaNotificationRepository(getClient);
  const realtimeHub = createRealtimeNotificationHub();

  const app = createApiApp({
    authRepo,
    notificationRepo,
    realtimeHub,
  });
  const httpServer = http.createServer(app);
  attachSocketServer(httpServer, {
    authRepo,
    notificationRepo,
    realtimeHub,
  });

  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`DevConnect Pro listening on http://0.0.0.0:${port}`);
  });
}

startServer();
