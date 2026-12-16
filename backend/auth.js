import { promisify } from 'node:util';
import { Router } from 'express';
import { describeBrowser, writeAudit } from './audit.js';
import { HttpError } from './errors.js';
import { hashPassword, passwordMark, verifyPassword } from './passwords.js';
import { createFailureLimiter } from './security.js';
import { REMEMBER_MS, SESSION_COOKIE, endSessions } from './sessions.js';
import { body, boolean, newPassword } from './validation.js';

const MAX_ATTEMPTS = 5;
const SHOW_REMAINING_FROM = 3;
const LOCK_MS = 15 * 60 * 1000;

const selectUser = `
  SELECT u.user_id, u.email, u.password_hash, u.first_name, u.last_name, u.is_active,
         u.failed_login_count, u.locked_until,
         COALESCE(d.name, '') AS department, COALESCE(r.name = 'Admin' AND r.is_active = 1, 0) AS is_admin
  FROM users u
  LEFT JOIN departments d ON d.department_id = u.department_id
  LEFT JOIN roles r ON r.role_id = u.role_id`;

function toUser(row) {
  return {
    id: row.user_id,
    name: `${row.first_name} ${row.last_name}`,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    department: row.department,
    role: row.is_admin ? 'admin' : 'nutzer',
  };
}

// Read on every request, so a disabled account or a new role takes effect at once.
async function sessionUser(database, req) {
  const { userId, mark } = req.session ?? {};
  if (!userId) return null;
  const [row] = await database.execute(`${selectUser} WHERE u.user_id = ?`, [userId]);
  return row && row.is_active && passwordMark(row.password_hash) === mark ? toUser(row) : null;
}

export function requireUser(database) {
  return async (req, res, next) => {
    req.user = await sessionUser(database, req);
    if (!req.user) throw new HttpError(401, 'UNAUTHENTICATED', 'Bitte melden Sie sich an.');
    next();
  };
}

export function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Dafür sind Administratorrechte nötig.');
  }
  next();
}

function locked(until) {
  return new HttpError(423, 'ACCOUNT_LOCKED',
    'Zu viele Fehlversuche. Das Konto ist vorübergehend gesperrt, bitte versuchen Sie es in 15 Minuten erneut.',
    { extra: { lockedUntil: until.toISOString() } });
}

function wrongCredentials(count) {
  const extra = count >= SHOW_REMAINING_FROM ? { remainingAttempts: MAX_ATTEMPTS - count } : undefined;
  return new HttpError(401, 'INVALID_CREDENTIALS', 'E-Mail-Adresse oder Passwort ist falsch.', { extra });
}

/** Attempts still counted: an expired lock starts over. */
function countedFailures(count, lockedUntil, now) {
  return lockedUntil && lockedUntil <= now ? 0 : count;
}

function nextFailure(count, now) {
  const failures = count + 1;
  return { count: failures, lockedUntil: failures >= MAX_ATTEMPTS ? new Date(now.getTime() + LOCK_MS) : null };
}

/** Addresses without an account answer exactly like real ones, including the lock. */
function createUnknownAccounts() {
  const entries = new Map();
  return {
    lockedUntil(email, now) {
      const until = entries.get(email)?.lockedUntil;
      return until > now ? until : null;
    },
    fail(email, now) {
      const entry = entries.get(email) ?? { count: 0, lockedUntil: null };
      const failure = nextFailure(countedFailures(entry.count, entry.lockedUntil, now), now);
      entries.delete(email);
      entries.set(email, failure);
      if (entries.size > 5000) entries.delete(entries.keys().next().value);
      return failure;
    },
  };
}

export function createAuthRouter(database, { failureLimit } = {}) {
  const router = Router();
  const limiter = createFailureLimiter({ limit: failureLimit });
  const unknownAccounts = createUnknownAccounts();

  async function checkCredentials(email, password, req) {
    const now = new Date();
    const [found] = await database.execute(`${selectUser} WHERE u.email = ?`, [email]);
    const lockedUntil = found ? found.locked_until : unknownAccounts.lockedUntil(email, now);
    if (lockedUntil > now) throw locked(lockedUntil);

    const correct = await verifyPassword(password, found?.password_hash);
    if (!found) {
      const failure = unknownAccounts.fail(email, now);
      throw failure.lockedUntil ? locked(failure.lockedUntil) : wrongCredentials(failure.count);
    }

    // The outcome is returned, not thrown: a throw would roll back the counter.
    const outcome = await database.transaction(async (tx) => {
      await tx.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [found.user_id]);
      const [row] = await tx.execute(`${selectUser} WHERE u.user_id = ?`, [found.user_id]);
      if (!row) return { error: wrongCredentials(1) };
      // Guesses sent in parallel also end at the limit.
      if (row.locked_until > now) return { error: locked(row.locked_until) };
      if (!correct || row.password_hash !== found.password_hash) {
        const failure = nextFailure(countedFailures(row.failed_login_count, row.locked_until, now), now);
        await tx.execute('UPDATE users SET failed_login_count = ?, locked_until = ? WHERE user_id = ?',
          [failure.count, failure.lockedUntil, row.user_id]);
        return { error: failure.lockedUntil ? locked(failure.lockedUntil) : wrongCredentials(failure.count) };
      }
      if (!row.is_active) {
        return { error: new HttpError(403, 'ACCOUNT_DISABLED', 'Dieses Konto ist gesperrt. Bitte wenden Sie sich an die Administration.') };
      }
      const user = toUser(row);
      await tx.execute('UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ? WHERE user_id = ?',
        [now, row.user_id]);
      await writeAudit(tx, user, 'login', describeBrowser(req.get('user-agent')));
      return { user, mark: passwordMark(row.password_hash) };
    });
    if (outcome.error) throw outcome.error;
    return outcome;
  }

  router.post('/login', async (req, res) => {
    const input = body(req);
    const remember = boolean(input.remember, 'remember', false);
    if (typeof input.email !== 'string' || typeof input.password !== 'string'
      || !input.email.trim() || !input.password || input.email.length > 255 || input.password.length > 1000) {
      throw new HttpError(400, 'INVALID_INPUT', 'Bitte geben Sie E-Mail-Adresse und Passwort ein.');
    }
    limiter.check(req.ip);
    let result;
    try {
      result = await checkCredentials(input.email.trim().toLowerCase(), input.password, req);
    } catch (error) {
      if (error instanceof HttpError && [401, 423].includes(error.status)) limiter.fail(req.ip);
      throw error;
    }
    // A new session ID on login prevents session fixation.
    await promisify(req.session.regenerate).call(req.session);
    req.session.userId = result.user.id;
    req.session.mark = result.mark;
    if (remember) req.session.cookie.maxAge = REMEMBER_MS;
    await promisify(req.session.save).call(req.session);
    res.json({ user: result.user });
  });

  router.post('/logout', async (req, res) => {
    const user = await sessionUser(database, req);
    if (user) await writeAudit(database, user, 'logout');
    await promisify(req.session.destroy).call(req.session);
    res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
    res.status(204).end();
  });

  router.get('/me', requireUser(database), (req, res) => {
    res.json({ user: req.user });
  });

  router.post('/password', requireUser(database), async (req, res) => {
    const input = body(req);
    const password = newPassword(input.newPassword);
    const wrong = new HttpError(400, 'WRONG_PASSWORD', 'Das aktuelle Passwort ist falsch.');
    limiter.check(req.ip);
    const [row] = await database.execute('SELECT password_hash FROM users WHERE user_id = ?', [req.user.id]);
    if (typeof input.currentPassword !== 'string' || !await verifyPassword(input.currentPassword, row.password_hash)) {
      limiter.fail(req.ip);
      throw wrong;
    }
    const hash = await hashPassword(password);
    await database.transaction(async (tx) => {
      const result = await tx.execute('UPDATE users SET password_hash = ? WHERE user_id = ? AND password_hash = ?',
        [hash, req.user.id, row.password_hash]);
      if (result.affectedRows !== 1) throw wrong;
      await endSessions(tx, req.user.id, req.sessionID);
      await writeAudit(tx, req.user, 'password_reset', 'Eigenes Passwort geändert');
    });
    req.session.mark = passwordMark(hash);
    await promisify(req.session.save).call(req.session);
    res.status(204).end();
  });

  return router;
}
