import { setTimeout as delay } from 'node:timers/promises';
import mariadb from 'mariadb';
import { HttpError } from './errors.js';

const MAX_ATTEMPTS = 4;
const ER_DUP_ENTRY = 1062;
const ER_LOCK_WAIT_TIMEOUT = 1205;
// Deadlock, or (newer MariaDB) a row changed since the snapshot was taken.
const RETRYABLE = new Set([1213, 1020]);

/** Thrown inside a transaction to roll back and run it again with fresh data. */
export class RetryTransaction extends Error {}

export function isDuplicate(error) {
  return error?.errno === ER_DUP_ENTRY;
}

// The driver encodes Date parameters in the local time zone of the process,
// so dates cross the connection as UTC strings in both directions.
function toParam(value) {
  return value instanceof Date ? value.toISOString().slice(0, 19).replace('T', ' ') : value;
}

function typeCast(column, next) {
  if (column.type !== 'DATETIME') return next();
  const value = column.string();
  return value === null ? null : new Date(`${value.replace(' ', 'T')}Z`);
}

function unavailable(cause) {
  return new HttpError(503, 'DATABASE_UNAVAILABLE', 'Die Datenbank ist derzeit nicht verfügbar.', { cause });
}

function busy(cause) {
  return new HttpError(503, 'DATABASE_BUSY', 'Gerade greifen viele Personen gleichzeitig zu. Bitte versuchen Sie es noch einmal.', { cause });
}

export function connectionOptions(env) {
  return {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    database: env.DB_NAME,
    user: env.DB_USER,
    password: env.DB_PASSWORD || '',
    connectTimeout: 2000,
    timezone: '+00:00',
    dateStrings: true,
    typeCast,
    insertIdAsNumber: true,
    bigIntAsNumber: true,
    sessionVariables: { innodb_lock_wait_timeout: 5 },
  };
}

export function createDatabase(env = process.env) {
  // No connection attempt without configuration; health and static files still work.
  const pool = env.DB_USER && env.DB_NAME ? mariadb.createPool({
    ...connectionOptions(env),
    connectionLimit: 10,
    minimumIdle: 0,
    acquireTimeout: 4000,
  }) : null;

  function requirePool() {
    if (!pool) throw unavailable(new Error('DB_USER and DB_NAME must be configured'));
    return pool;
  }

  async function attempt(work) {
    let connection;
    try {
      connection = await requirePool().getConnection();
    } catch (error) {
      throw error instanceof HttpError ? error : unavailable(error);
    }
    try {
      // READ COMMITTED: checks made after waiting for a lock must see what the
      // previous lock holder wrote, not an older snapshot.
      await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await connection.beginTransaction();
      const result = await work({
        execute: (sql, params = []) => connection.execute(sql, params.map(toParam)),
      });
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      await connection.release();
    }
  }

  return {
    async execute(sql, params = []) {
      try {
        return await requirePool().execute(sql, params.map(toParam));
      } catch (cause) {
        throw cause instanceof HttpError ? cause : unavailable(cause);
      }
    },

    /** Runs work({ execute }) atomically; it may run again after a deadlock. */
    async transaction(work) {
      for (let count = 1; ; count++) {
        try {
          return await attempt(work);
        } catch (error) {
          if (error instanceof HttpError || isDuplicate(error)) throw error;
          if (error.errno === ER_LOCK_WAIT_TIMEOUT) throw busy(error);
          if (error instanceof RetryTransaction || RETRYABLE.has(error.errno)) {
            if (count === MAX_ATTEMPTS) throw busy(error);
            await delay(count * 20 + Math.random() * 60);
            continue;
          }
          throw error.sqlState || error.fatal ? unavailable(error) : error;
        }
      }
    },

    async close() {
      if (pool) await pool.end();
    },
  };
}
