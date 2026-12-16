import { Router } from 'express';
import { writeAudit } from './audit.js';
import { isDuplicate } from './database.js';
import { HttpError, invalidInput, notFound } from './errors.js';
import { hashPassword, initialPassword } from './passwords.js';
import { endSessions } from './sessions.js';
import { body, boolean, email, idParam, oneOf, text } from './validation.js';

const ROLE_NAMES = { nutzer: 'User', admin: 'Admin' };
const ROLE_LABELS = { nutzer: 'Nutzer', admin: 'Admin' };

const selectUsers = `
  SELECT u.user_id, u.first_name, u.last_name, u.email, u.department_id, u.is_active, u.last_login_at,
         COALESCE(d.name, '') AS department, COALESCE(r.name = 'Admin' AND r.is_active = 1, 0) AS is_admin
  FROM users u
  LEFT JOIN departments d ON d.department_id = u.department_id
  LEFT JOIN roles r ON r.role_id = u.role_id`;

function toAdminUser(row) {
  return {
    id: row.user_id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    department: row.department,
    role: row.is_admin ? 'admin' : 'nutzer',
    active: Boolean(row.is_active),
    lastLogin: row.last_login_at,
  };
}

function readUser(req) {
  const input = body(req);
  return {
    firstName: text(input.firstName, 'Vorname', 100),
    lastName: text(input.lastName, 'Nachname', 100),
    email: email(input.email),
    department: text(input.department, 'Abteilung', 100, { optional: true }),
    role: oneOf(input.role, 'role', Object.keys(ROLE_NAMES)),
  };
}

function fullName(user) {
  return `${user.firstName} ${user.lastName}`;
}

function emailTaken() {
  return new HttpError(409, 'EMAIL_TAKEN', 'Für diese E-Mail-Adresse gibt es bereits ein Konto.');
}

function selfChange(message) {
  return new HttpError(409, 'SELF_CHANGE', message);
}

async function loadUser(tx, userId, { lock = false } = {}) {
  if (lock) await tx.execute('SELECT user_id FROM users WHERE user_id = ? FOR UPDATE', [userId]);
  const [row] = await tx.execute(`${selectUsers} WHERE u.user_id = ?`, [userId]);
  if (!row) throw notFound('USER_NOT_FOUND', 'Dieses Benutzerkonto gibt es nicht.');
  return toAdminUser(row);
}

async function departmentId(tx, name) {
  const [row] = await tx.execute('SELECT department_id FROM departments WHERE name = ? AND is_active = 1', [name]);
  if (!row) throw invalidInput(name ? `Die Abteilung „${name}“ gibt es nicht.` : 'Bitte wählen Sie eine Abteilung.');
  return row.department_id;
}

async function roleId(tx, role) {
  const [row] = await tx.execute('SELECT role_id FROM roles WHERE name = ?', [ROLE_NAMES[role]]);
  if (!row) throw new Error(`Role ${ROLE_NAMES[role]} is missing; load db/021_seed_roles.sql.`);
  return row.role_id;
}

export function createAdminUsersRouter(database) {
  const router = Router();

  router.get('/', async (req, res) => {
    const rows = await database.execute(`${selectUsers} ORDER BY u.last_name, u.first_name, u.user_id`);
    res.json(rows.map(toAdminUser));
  });

  router.post('/', async (req, res) => {
    const input = readUser(req);
    const password = initialPassword();
    const hash = await hashPassword(password);
    const user = await database.transaction(async (tx) => {
      const result = await tx.execute(`
        INSERT INTO users (department_id, role_id, email, password_hash, first_name, last_name)
        VALUES (?, ?, ?, ?, ?, ?)`, [
        await departmentId(tx, input.department), await roleId(tx, input.role),
        input.email, hash, input.firstName, input.lastName,
      ]);
      await writeAudit(tx, req.user, 'user_created', `${fullName(input)} (${input.department}), Rolle ${ROLE_LABELS[input.role]}`);
      return loadUser(tx, result.insertId);
    }).catch((error) => { throw isDuplicate(error) ? emailTaken() : error; });
    res.status(201).json({ user, initialPassword: password });
  });

  router.put('/:id', async (req, res) => {
    const userId = idParam(req);
    const input = readUser(req);
    const user = await database.transaction(async (tx) => {
      const before = await loadUser(tx, userId, { lock: true });
      const roleChanged = before.role !== input.role;
      if (roleChanged && userId === req.user.id) {
        throw selfChange('Sie können sich nicht selbst die Administratorrechte entziehen.');
      }
      await tx.execute('UPDATE users SET first_name = ?, last_name = ?, email = ? WHERE user_id = ?',
        [input.firstName, input.lastName, input.email, userId]);
      if (before.department !== input.department) {
        await tx.execute('UPDATE users SET department_id = ? WHERE user_id = ?', [await departmentId(tx, input.department), userId]);
      }
      if (roleChanged) {
        await tx.execute('UPDATE users SET role_id = ? WHERE user_id = ?', [await roleId(tx, input.role), userId]);
      }
      const after = await loadUser(tx, userId);
      if (['firstName', 'lastName', 'email', 'department'].some((key) => before[key] !== after[key])) {
        await writeAudit(tx, req.user, 'user_changed', `Stammdaten geändert: ${fullName(after)} (${after.department})`);
      }
      if (roleChanged) {
        await writeAudit(tx, req.user, 'role_changed', `${fullName(after)}: ${ROLE_LABELS[before.role]} → ${ROLE_LABELS[after.role]}`);
      }
      return after;
    }).catch((error) => { throw isDuplicate(error) ? emailTaken() : error; });
    res.json(user);
  });

  router.put('/:id/active', async (req, res) => {
    const userId = idParam(req);
    const active = boolean(body(req).active, 'active');
    if (!active && userId === req.user.id) throw selfChange('Sie können Ihr eigenes Konto nicht sperren.');
    const user = await database.transaction(async (tx) => {
      const before = await loadUser(tx, userId, { lock: true });
      if (active) {
        await tx.execute('UPDATE users SET is_active = 1, failed_login_count = 0, locked_until = NULL WHERE user_id = ?', [userId]);
      } else {
        await tx.execute('UPDATE users SET is_active = 0 WHERE user_id = ?', [userId]);
        await endSessions(tx, userId);
      }
      if (before.active !== active) {
        await writeAudit(tx, req.user, 'user_locked', `${fullName(before)}: Konto ${active ? 'entsperrt' : 'gesperrt'}`);
      }
      return loadUser(tx, userId);
    });
    res.json(user);
  });

  router.post('/:id/password', async (req, res) => {
    const userId = idParam(req);
    const password = initialPassword();
    const hash = await hashPassword(password);
    await database.transaction(async (tx) => {
      const user = await loadUser(tx, userId, { lock: true });
      await tx.execute('UPDATE users SET password_hash = ?, failed_login_count = 0, locked_until = NULL WHERE user_id = ?', [hash, userId]);
      await endSessions(tx, userId);
      await writeAudit(tx, req.user, 'password_reset', `${fullName(user)}: neues Passwort vergeben`);
    });
    res.json({ initialPassword: password });
  });

  return router;
}
