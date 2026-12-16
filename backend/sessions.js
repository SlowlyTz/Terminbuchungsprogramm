import { randomBytes } from 'node:crypto';
import session from 'express-session';

export const SESSION_COOKIE = 'raumbuchung.sid';
export const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const DEFAULT_TTL = 12 * 60 * 60;
const TOUCH_INTERVAL = 5 * 60;

const seconds = () => Math.floor(Date.now() / 1000);

function expiry(data) {
  const maxAge = data.cookie?.originalMaxAge;
  return seconds() + (maxAge ? Math.floor(maxAge / 1000) : DEFAULT_TTL);
}

class DatabaseStore extends session.Store {
  constructor(database) {
    super();
    this.database = database;
  }

  get(id, callback) {
    this.database.execute('SELECT data FROM sessions WHERE session_id = ? AND expires > ?', [id, seconds()])
      .then(([row]) => (row ? JSON.parse(row.data) : null))
      .then((data) => callback(null, data), callback);
  }

  set(id, data, callback = () => {}) {
    this.database.execute(
      `INSERT INTO sessions (session_id, expires, data) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE expires = VALUES(expires), data = VALUES(data)`,
      [id, expiry(data), JSON.stringify(data)],
    ).then(() => callback(null), callback);
  }

  // Update only: a request still running must not bring back a deleted session.
  touch(id, data, callback = () => {}) {
    const expires = expiry(data);
    this.database.execute(
      'UPDATE sessions SET expires = ? WHERE session_id = ? AND expires < ?',
      [expires, id, expires - TOUCH_INTERVAL],
    ).then(() => callback(null), callback);
  }

  destroy(id, callback = () => {}) {
    this.database.execute('DELETE FROM sessions WHERE session_id = ?', [id])
      .then(() => callback(null), callback);
  }
}

export function sessionSecret(env, logger = console) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (env.NODE_ENV === 'production' && env.DB_USER && env.DB_NAME) {
    throw new Error('SESSION_SECRET must be set in production (see backend/.env.example).');
  }
  if (env.DB_USER && env.DB_NAME) {
    logger.warn('SESSION_SECRET is not set; sessions end when the server restarts.');
  }
  return randomBytes(32).toString('hex');
}

export function createSessionMiddleware(database, secret) {
  return session({
    name: SESSION_COOKIE,
    secret,
    store: new DatabaseStore(database),
    resave: false,
    saveUninitialized: false,
    cookie: { path: '/', httpOnly: true, sameSite: 'lax', secure: 'auto' },
  });
}

export async function endSessions(db, userId, exceptId = '') {
  await db.execute(
    "DELETE FROM sessions WHERE JSON_VALUE(data, '$.userId') = ? AND session_id <> ?",
    [userId, exceptId],
  );
}

export async function deleteExpiredSessions(database) {
  await database.execute('DELETE FROM sessions WHERE expires <= ?', [seconds()]);
}
