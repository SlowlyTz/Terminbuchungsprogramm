import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAdminRouter } from './admin.js';
import { createAuthRouter, requireAdmin, requireUser } from './auth.js';
import { createBookingsRouter } from './bookings.js';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './demo/accounts.js';
import { HttpError } from './errors.js';
import { createInvitationsRouter } from './invitations.js';
import { createPeopleRouter } from './people.js';
import { createRoomsRouter } from './rooms.js';
import { securityHeaders, writeGuard } from './security.js';
import { createSessionMiddleware, sessionSecret } from './sessions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '../frontend/dist/frontend/browser');

export function createApp({ database, logger = console, env = process.env, clock, failureLimit }) {
  const app = express();
  const staticDir = fs.existsSync(frontendDir) ? frontendDir : path.join(__dirname, 'public');

  // Behind nginx: trust X-Forwarded-* so secure cookies and req.ip work later.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  }, writeGuard({
    allowedOrigins: (env.APP_ORIGIN || '').split(',').map((origin) => origin.trim()),
    production: env.NODE_ENV === 'production',
  }), express.json());

  // Liveness only: deliberately independent of MariaDB availability.
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });
  app.get('/api/config', (req, res) => {
    res.json(env.DEMO_MODE === 'true'
      ? { demoMode: true, demoPassword: DEMO_PASSWORD, demoAccounts: DEMO_ACCOUNTS }
      : { demoMode: false });
  });

  const signedIn = requireUser(database);
  app.use('/api', createSessionMiddleware(database, sessionSecret(env, logger)));
  app.use('/api/auth', createAuthRouter(database, { failureLimit }));
  app.use('/api/rooms', signedIn, createRoomsRouter(database));
  app.use('/api/people', signedIn, createPeopleRouter(database));
  app.use('/api/bookings', signedIn, createBookingsRouter(database, { clock }));
  app.use('/api/invitations', signedIn, createInvitationsRouter(database, { clock }));
  app.use('/api/admin', signedIn, requireAdmin, createAdminRouter(database, { clock }));
  app.use('/api', (req, res, next) => {
    next(new HttpError(404, 'NOT_FOUND', 'API-Endpunkt nicht gefunden.'));
  });

  app.use(express.static(staticDir));
  app.get('/{*path}', (req, res) => {
    // A missing script must not answer with the page, e.g. in a tab opened before an update.
    if (path.extname(req.path)) return res.status(404).type('text').send('Nicht gefunden');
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
    // Other client errors found by Express, e.g. a broken URL or an aborted upload.
    if (!(err instanceof HttpError) && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: { code: 'INVALID_INPUT', message: 'Ungültige Anfrage.' } });
    }
    if (!(err instanceof HttpError) || err.status >= 500) logger.error(err);
    const known = err instanceof HttpError;
    res.status(known ? err.status : 500).json({
      error: {
        code: known ? err.code : 'INTERNAL_ERROR',
        message: known ? err.message : 'Interner Serverfehler.',
        ...(known ? err.extra : {}),
      },
    });
  });
  return app;
}
