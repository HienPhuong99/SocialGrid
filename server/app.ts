import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { createApiRouter } from './routes.js';

export function createApp(): express.Express {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  app.use('/api', createApiRouter());

  // Serve built frontend in production when dist/ exists
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}
