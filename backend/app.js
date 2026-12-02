import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from './errors.js';
import { createRoomsRouter } from './rooms.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '../frontend/dist/frontend/browser');

export function createApp({ database, logger = console }) {
  const app = express();
  const staticDir = fs.existsSync(frontendDir) ? frontendDir : path.join(__dirname, 'public');

  // Behind nginx: trust X-Forwarded-* so secure cookies and req.ip work later.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json());

  // Liveness only: deliberately independent of MariaDB availability.
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });
  app.use('/api/rooms', createRoomsRouter(database));
  app.use('/api', (req, res, next) => {
    next(new HttpError(404, 'NOT_FOUND', 'API-Endpunkt nicht gefunden.'));
  });

  app.use(express.static(staticDir));
  app.get('/{*path}', (req, res) => {
    res.sendFile(path.join(staticDir, 'index.html'));
  });

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Ungültiges JSON.' } });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Anfrage zu groß.' } });
    }
    if (!(err instanceof HttpError) || err.status >= 500) logger.error(err);
    const known = err instanceof HttpError;
    res.status(known ? err.status : 500).json({
      error: {
        code: known ? err.code : 'INTERNAL_ERROR',
        message: known ? err.message : 'Interner Serverfehler.',
      },
    });
  });
  return app;
}
