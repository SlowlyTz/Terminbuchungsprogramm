import { Router } from 'express';

/** Records an action; pass the transaction it belongs to, so both succeed or fail together. */
export async function writeAudit(db, user, action, details = '') {
  await db.execute(
    'INSERT INTO audit_log (user_id, user_name, action, details) VALUES (?, ?, ?, ?)',
    [user.id, user.name, action, details.slice(0, 1000)],
  );
}

export function describeBrowser(userAgent = '') {
  const browsers = [['Edg', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']];
  const match = browsers.find(([token]) => userAgent.includes(token));
  if (!match) return 'Anmeldung über die Weboberfläche';
  return `Browser ${match[1]}${/Mobi|Android/.test(userAgent) ? ', Mobil' : ''}`;
}

export function createAuditRouter(database) {
  const router = Router();
  router.get('/', async (req, res) => {
    const rows = await database.execute(`
      SELECT audit_log_id, created_at, user_name, action, details
      FROM audit_log ORDER BY created_at DESC, audit_log_id DESC LIMIT 1000`);
    res.json(rows.map((row) => ({
      id: row.audit_log_id,
      at: row.created_at,
      userName: row.user_name,
      action: row.action,
      details: row.details,
    })));
  });
  return router;
}
