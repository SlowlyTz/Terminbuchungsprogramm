import mariadb from 'mariadb';
import { HttpError } from './errors.js';

export function createDatabase(env = process.env) {
  // No connection attempt without configuration; health and static files still work.
  const pool = env.DB_USER && env.DB_NAME ? mariadb.createPool({
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD || '',
    connectionLimit: 5,
    minimumIdle: 0,
    connectTimeout: 2000,
    acquireTimeout: 3000,
    timezone: '+00:00',
  }) : null;

  return {
    async execute(sql, params) {
      try {
        if (!pool) throw new Error('DB_USER and DB_NAME must be configured');
        return await pool.execute(sql, params);
      } catch (cause) {
        throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'Die Datenbank ist derzeit nicht verfügbar.', { cause });
      }
    },
    async close() {
      if (pool) await pool.end();
    },
  };
}
