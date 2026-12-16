import { HttpError } from './errors.js';

// 'unsafe-hashes' plus the hash allows exactly one inline handler: the
// onload="this.media='all'" that the Angular build puts on its stylesheet link.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "script-src-attr 'unsafe-hashes' 'sha256-MhtPZXr7+LpJUY5qtMutB+qWfQtMaPccfe7QXtCcEYc='",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.set({
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function parseOrigin(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/** Refuses writes sent by other websites and bodies other than JSON. */
export function writeGuard({ allowedOrigins = [], production = false } = {}) {
  const allowedHosts = new Set(allowedOrigins.map((value) => parseOrigin(value)?.host).filter(Boolean));
  return (req, res, next) => {
    if (READ_METHODS.has(req.method)) return next();
    if (req.headers.origin !== undefined) {
      const origin = parseOrigin(req.headers.origin);
      const trusted = origin && (origin.host === req.host || allowedHosts.has(origin.host)
        // The Angular dev server runs on another port than the API.
        || (!production && LOCAL_HOSTS.has(origin.hostname)));
      if (!trusted) throw new HttpError(403, 'FORBIDDEN_ORIGIN', 'Die Anfrage kommt von einer fremden Website und wurde abgelehnt.');
    }
    const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length']) > 0;
    if (hasBody && !req.is('application/json')) {
      throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Daten müssen als application/json gesendet werden.');
    }
    next();
  };
}

/**
 * Counts failures only. The limit is generous because a whole class may share
 * one address; guessing a single account is stopped by the account lock.
 */
export function createFailureLimiter({ limit = 200, windowMs = 15 * 60 * 1000 } = {}) {
  const failures = new Map();
  return {
    check(key) {
      const entry = failures.get(key);
      if (!entry) return;
      if (entry.until <= Date.now()) failures.delete(key);
      else if (entry.count >= limit) {
        throw new HttpError(429, 'TOO_MANY_REQUESTS', 'Zu viele fehlgeschlagene Anmeldungen. Bitte versuchen Sie es in einigen Minuten erneut.');
      }
    },
    fail(key) {
      const now = Date.now();
      if (failures.size > 10_000) {
        for (const [other, entry] of failures) if (entry.until <= now) failures.delete(other);
      }
      const entry = failures.get(key);
      if (entry && entry.until > now) entry.count++;
      else failures.set(key, { count: 1, until: now + windowMs });
    },
  };
}
