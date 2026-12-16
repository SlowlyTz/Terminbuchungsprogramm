import { hashPassword } from '../passwords.js';
import { DEMO_PASSWORD } from './accounts.js';
import { ROOMS, USERS } from './data.js';
import { planDemo } from './plan.js';

async function requiredId(tx, sql, params, label) {
  const [row] = await tx.execute(sql, params);
  if (!row) throw new Error(`${label} fehlt in der Datenbank. Bitte zuerst die Seeds db/021 bis db/026 laden.`);
  return Object.values(row)[0];
}

// Found by e-mail, or by its seed ID if the address was changed during a demo.
async function restoreUsers(tx, hash, lastLogins) {
  const ids = new Map();
  for (const [key, [seedId, email, firstName, lastName, department, role, active]] of Object.entries(USERS)) {
    const id = await requiredId(tx, `
      SELECT user_id FROM users WHERE email = ? OR (user_id = ? AND (first_name = ? OR last_name = ?))
      ORDER BY email = ? DESC LIMIT 1`, [email, seedId, firstName, lastName, email], `Benutzer ${email}`);
    const departmentId = await requiredId(tx, 'SELECT department_id FROM departments WHERE name = ?', [department], `Abteilung ${department}`);
    const roleId = await requiredId(tx, 'SELECT role_id FROM roles WHERE name = ?', [role], `Rolle ${role}`);
    await tx.execute(`
      UPDATE users SET email = ?, first_name = ?, last_name = ?, department_id = ?, role_id = ?, is_active = ?,
        password_hash = ?, failed_login_count = 0, locked_until = NULL, last_login_at = ?
      WHERE user_id = ?`,
    [email, firstName, lastName, departmentId, roleId, active, hash, lastLogins.get(key) ?? null, id]);
    ids.set(key, id);
  }
  return ids;
}

async function restoreRooms(tx) {
  const ids = new Map();
  for (const [name, [seedId, floor, capacity, active, equipment]] of Object.entries(ROOMS)) {
    const id = await requiredId(tx, 'SELECT room_id FROM rooms WHERE name = ? OR room_id = ? ORDER BY name = ? DESC LIMIT 1',
      [name, seedId, name], `Raum ${name}`);
    await tx.execute('UPDATE rooms SET name = ?, floor = ?, capacity = ?, is_active = ? WHERE room_id = ?',
      [name, floor, capacity, active, id]);
    await tx.execute('UPDATE room_equipment SET is_active = 0 WHERE room_id = ?', [id]);
    for (const item of equipment) {
      const equipmentId = await requiredId(tx, 'SELECT equipment_id FROM equipment WHERE name = ?', [item], `Ausstattung ${item}`);
      const [link] = await tx.execute(
        'SELECT room_equipment_id FROM room_equipment WHERE room_id = ? AND equipment_id = ? LIMIT 1', [id, equipmentId]);
      if (link) await tx.execute('UPDATE room_equipment SET is_active = 1 WHERE room_equipment_id = ?', [link.room_equipment_id]);
      else await tx.execute('INSERT INTO room_equipment (room_id, equipment_id) VALUES (?, ?)', [id, equipmentId]);
    }
    ids.set(name, id);
  }
  return ids;
}

async function insertMeeting(tx, meeting, userIds, roomIds, seriesId) {
  const organizer = userIds.get(meeting.by);
  const replaced = meeting.before || meeting.cancelled;
  const insertVersion = async (meetingId, { start, end }, status, createdAt, active) => {
    const result = await tx.execute(`
      INSERT INTO bookings (meeting_id, room_id, organizer_id, booking_series_id, starts_at, ends_at, title, is_online,
        status, created_by_id, created_at, is_active, deactivated_by_id, deactivated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
      meetingId, roomIds.get(meeting.room), organizer, seriesId, start, end, meeting.title, meeting.online,
      status, organizer, createdAt, active, active ? null : organizer, active ? null : meeting.changedAt,
    ]);
    return result.insertId;
  };
  const meetingId = await insertVersion(0, meeting.before ?? meeting, 'geplant', meeting.createdAt, !replaced);
  await tx.execute('UPDATE bookings SET meeting_id = booking_id WHERE booking_id = ?', [meetingId]);
  if (replaced) {
    await insertVersion(meetingId, meeting, meeting.cancelled ? 'abgesagt' : 'geplant', meeting.changedAt, true);
  }

  const invitedAt = meeting.before ? meeting.changedAt : meeting.createdAt;
  for (const person of meeting.people) {
    const userId = userIds.get(person.user);
    const insertReply = (status, createdBy, createdAt, active) => tx.execute(`
      INSERT INTO booking_participants (meeting_id, user_id, role, status, is_online, created_by_id, created_at,
        is_active, deactivated_by_id, deactivated_at)
      VALUES (?, ?, 'pflicht', ?, ?, ?, ?, ?, ?, ?)`,
    [meetingId, userId, status, person.online, createdBy, createdAt, active, active ? null : userId, active ? null : meeting.repliedAt]);
    const replied = person.status !== 'eingeladen';
    await insertReply('eingeladen', organizer, invitedAt, !replied);
    if (replied) await insertReply(person.status, userId, meeting.repliedAt, true);
  }
}

/** Replaces all bookings, the audit log and sessions with demo data around `now`. */
export async function resetDemo(database, now = new Date()) {
  const { meetings, audit, lastLogins } = planDemo(now);
  const hash = await hashPassword(DEMO_PASSWORD);
  await database.transaction(async (tx) => {
    for (const table of ['booking_participants', 'bookings', 'booking_series', 'audit_log', 'sessions']) {
      await tx.execute(`DELETE FROM ${table}`);
    }
    const userIds = await restoreUsers(tx, hash, lastLogins);
    const roomIds = await restoreRooms(tx);
    const seriesIds = new Map();
    for (const meeting of meetings) {
      const { series } = meeting;
      if (series && !seriesIds.has(series.key)) {
        const result = await tx.execute('INSERT INTO booking_series (frequency, until_date) VALUES (?, ?)', [series.frequency, series.until]);
        seriesIds.set(series.key, result.insertId);
      }
      await insertMeeting(tx, meeting, userIds, roomIds, series ? seriesIds.get(series.key) : null);
    }
    for (const entry of audit) {
      const [, , firstName, lastName] = USERS[entry.by];
      await tx.execute('INSERT INTO audit_log (created_at, user_id, user_name, action, details) VALUES (?, ?, ?, ?, ?)',
        [entry.at, userIds.get(entry.by), `${firstName} ${lastName}`, entry.action, entry.details]);
    }
  });
  return { meetings: meetings.length, auditEntries: audit.length };
}
