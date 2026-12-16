import { Router } from 'express';
import { writeAudit } from './audit.js';
import { RetryTransaction } from './database.js';
import { HttpError, invalidInput, notFound } from './errors.js';
import { formatDay, formatTimes, withinOpeningHours } from './time.js';
import { body, boolean, id, idList, idParam, isoDate, text } from './validation.js';

const DEFAULT_TITLE = 'Besprechung';
const MAX_RANGE_MS = 800 * 24 * 60 * 60 * 1000;
const MINUTE = 60_000;
const INVITEE_STATUS = { eingeladen: 'open', angenommen: 'accepted', abgelehnt: 'declined' };

/** Condition for the current version (alias b) of meetings that take place. */
export const currentBooking = "b.is_active = 1 AND b.status = 'geplant'";

async function loadBookings(db, condition, params) {
  const rows = await db.execute(`
    SELECT b.meeting_id, b.room_id, b.organizer_id, b.title, b.starts_at, b.ends_at, b.is_online,
           u.first_name, u.last_name
    FROM bookings b
    JOIN rooms r ON r.room_id = b.room_id
    LEFT JOIN users u ON u.user_id = b.organizer_id
    WHERE ${currentBooking} AND ${condition}
    ORDER BY b.starts_at, b.meeting_id`, params);
  if (rows.length === 0) return [];
  const bookings = new Map(rows.map((row) => [row.meeting_id, {
    id: row.meeting_id,
    roomId: row.room_id,
    userId: row.organizer_id ?? 0,
    userName: row.organizer_id ? `${row.first_name} ${row.last_name}` : 'Gelöschtes Konto',
    title: row.title || DEFAULT_TITLE,
    start: row.starts_at,
    end: row.ends_at,
    online: Boolean(row.is_online),
    invitees: [],
    onlineInvitees: [],
  }]));
  const participants = await db.execute(`
    SELECT p.meeting_id, p.user_id, p.status, p.is_online, u.first_name, u.last_name,
           COALESCE(d.name, '') AS department
    FROM bookings b
    JOIN booking_participants p ON p.meeting_id = b.meeting_id AND p.is_active = 1
    JOIN users u ON u.user_id = p.user_id
    LEFT JOIN departments d ON d.department_id = u.department_id
    WHERE ${currentBooking} AND ${condition}
    ORDER BY u.last_name, u.first_name, u.user_id`, params);
  for (const row of participants) {
    const booking = bookings.get(row.meeting_id);
    booking?.[row.is_online ? 'onlineInvitees' : 'invitees'].push({
      id: row.user_id,
      name: `${row.first_name} ${row.last_name}`,
      department: row.department,
      status: INVITEE_STATUS[row.status],
    });
  }
  return [...bookings.values()];
}

async function loadBooking(db, meetingId) {
  const [booking] = await loadBookings(db, 'b.meeting_id = ?', [meetingId]);
  return booking;
}

function readInput(req) {
  const input = body(req);
  const start = isoDate(input.start, 'start');
  const end = isoDate(input.end, 'end');
  if (start % MINUTE || end % MINUTE) throw invalidInput('Beginn und Ende müssen auf volle Minuten fallen.');
  if (end <= start) throw invalidInput('Das Ende muss nach dem Beginn liegen.');
  const online = boolean(input.online, 'online', false);
  const inviteeIds = idList(input.inviteeIds, 'inviteeIds');
  // Without a video conference the online list is ignored, as documented in docs/api.md.
  const onlineIds = online ? idList(input.onlineInviteeIds, 'onlineInviteeIds') : [];
  if (inviteeIds.some((userId) => onlineIds.includes(userId))) {
    throw invalidInput('Eine Person kann nicht gleichzeitig im Raum und online teilnehmen.');
  }
  return {
    roomId: id(input.roomId, 'roomId'),
    start,
    end,
    title: text(input.title, 'Titel', 200, { optional: true }) || DEFAULT_TITLE,
    online,
    inviteeIds,
    onlineInviteeIds: onlineIds,
  };
}

function checkTime({ start, end }, now, { startUnchanged = false } = {}) {
  const currentMinute = now - (now % MINUTE);
  if (end <= now || (!startUnchanged && start < currentMinute)) {
    throw new HttpError(400, 'IN_PAST', 'Der gewählte Zeitraum liegt in der Vergangenheit.');
  }
  if (!withinOpeningHours(start, end)) {
    throw new HttpError(400, 'OUTSIDE_HOURS', 'Räume können Montag bis Freitag von 07:00 bis 19:00 Uhr gebucht werden, jeweils innerhalb eines Tages.');
  }
}

/**
 * The room row is the lock that serialises all bookings of a room: whoever
 * holds it can check for overlaps and write without anyone in between.
 */
async function lockRooms(tx, roomIds) {
  const rooms = new Map();
  for (const roomId of [...new Set(roomIds)].sort((a, b) => a - b)) {
    const [room] = await tx.execute(
      'SELECT room_id, name, capacity, is_active FROM rooms WHERE room_id = ? FOR UPDATE', [roomId]);
    if (room) rooms.set(roomId, room);
  }
  return rooms;
}

/** Locks rooms first, then the booking, so all writers queue up in the same order. */
async function lockBooking(tx, meetingId, user, now, otherRoomIds = []) {
  const select = `SELECT b.* FROM bookings b
    WHERE b.meeting_id = ? AND ${currentBooking} AND b.room_id IS NOT NULL`;
  const missing = () => notFound('BOOKING_NOT_FOUND', 'Diese Buchung gibt es nicht mehr.');
  const [seen] = await tx.execute(select, [meetingId]);
  if (!seen) throw missing();
  const rooms = await lockRooms(tx, [seen.room_id, ...otherRoomIds]);
  const [booking] = await tx.execute(`${select} FOR UPDATE`, [meetingId]);
  if (!booking) throw missing();
  // Moved to another room in the meantime: start again with the right locks.
  if (booking.room_id !== seen.room_id) throw new RetryTransaction();
  if (booking.organizer_id !== user.id && user.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Sie können nur Ihre eigenen Buchungen ändern oder absagen.');
  }
  if (booking.ends_at <= now) {
    throw new HttpError(409, 'BOOKING_PAST', 'Diese Buchung ist bereits vorbei und kann nicht mehr geändert werden.');
  }
  const [organizer] = await tx.execute(
    "SELECT CONCAT(first_name, ' ', last_name) AS name FROM users WHERE user_id = ?", [booking.organizer_id]);
  return { booking: { ...booking, organizer_name: organizer?.name }, rooms };
}

function requireRoom(rooms, roomId) {
  const room = rooms.get(roomId);
  if (!room?.is_active) throw notFound('ROOM_NOT_FOUND', 'Raum nicht gefunden.');
  return room;
}

async function checkConflict(tx, { roomId, start, end }, ignoreMeetingId = 0) {
  const [conflict] = await tx.execute(`
    SELECT b.title, b.starts_at, b.ends_at, CONCAT(u.first_name, ' ', u.last_name) AS user_name
    FROM bookings b LEFT JOIN users u ON u.user_id = b.organizer_id
    WHERE b.room_id = ? AND ${currentBooking} AND b.starts_at < ? AND b.ends_at > ? AND b.meeting_id <> ?
    ORDER BY b.starts_at LIMIT 1`, [roomId, end, start, ignoreMeetingId]);
  if (!conflict) return;
  throw new HttpError(409, 'ROOM_CONFLICT',
    `Der Raum ist in dieser Zeit schon belegt (${formatDay(conflict.starts_at)} ${formatTimes(conflict.starts_at, conflict.ends_at)}).`,
    { extra: { conflict: {
      title: conflict.title || DEFAULT_TITLE,
      start: conflict.starts_at,
      end: conflict.ends_at,
      userName: conflict.user_name ?? 'Gelöschtes Konto',
    } } });
}

function checkSeats(room, inviteeIds) {
  if (inviteeIds.length + 1 > room.capacity) {
    throw new HttpError(400, 'ROOM_FULL', `Raum ${room.name} hat nur ${room.capacity} Plätze. Weitere Personen können online teilnehmen.`);
  }
}

async function checkInvitees(tx, userIds, organizerId) {
  if (userIds.includes(organizerId)) {
    throw invalidInput('Die Person, die den Termin organisiert, muss nicht eingeladen werden.');
  }
  if (userIds.length === 0) return;
  const rows = await tx.execute(
    `SELECT user_id FROM users WHERE is_active = 1 AND user_id IN (${userIds.map(() => '?').join(', ')})`, userIds);
  if (rows.length !== userIds.length) {
    throw invalidInput('Mindestens eine eingeladene Person gibt es nicht oder ihr Konto ist gesperrt.');
  }
}

async function insertVersion(tx, booking) {
  const result = await tx.execute(`
    INSERT INTO bookings (meeting_id, room_id, organizer_id, booking_series_id, starts_at, ends_at, title,
      description, guest_count, note, is_online, status, created_by_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
    booking.meeting_id, booking.room_id, booking.organizer_id, booking.booking_series_id, booking.starts_at,
    booking.ends_at, booking.title, booking.description, booking.guest_count, booking.note, booking.is_online,
    booking.status, booking.created_by_id,
  ]);
  return result.insertId;
}

async function replaceVersion(tx, booking, changes, user) {
  await tx.execute(
    'UPDATE bookings SET is_active = 0, deactivated_by_id = ?, deactivated_at = UTC_TIMESTAMP() WHERE booking_id = ?',
    [user.id, booking.booking_id]);
  await insertVersion(tx, { ...booking, ...changes, created_by_id: user.id });
}

export async function insertParticipant(tx, participant) {
  await tx.execute(`
    INSERT INTO booking_participants (meeting_id, user_id, role, status, is_online, comment, created_by_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`, [
    participant.meeting_id, participant.user_id, participant.role, participant.status, participant.is_online,
    participant.comment, participant.created_by_id,
  ]);
}

export async function deactivateParticipant(tx, participantId, userId) {
  await tx.execute(`
    UPDATE booking_participants SET is_active = 0, deactivated_by_id = ?, deactivated_at = UTC_TIMESTAMP()
    WHERE booking_participant_id = ?`, [userId, participantId]);
}

/** Returns whether anyone was added, removed or moved between room and video. */
async function syncParticipants(tx, meetingId, organizerId, input, user, slotChanged) {
  const wanted = new Map([
    ...input.inviteeIds.map((userId) => [userId, false]),
    ...input.onlineInviteeIds.map((userId) => [userId, true]),
  ]);
  const current = await tx.execute(
    'SELECT * FROM booking_participants WHERE meeting_id = ? AND is_active = 1 FOR UPDATE', [meetingId]);
  const known = new Set(current.map((row) => row.user_id));
  const added = [...wanted.keys()].filter((userId) => !known.has(userId));
  // People already invited may stay even if their account was disabled since.
  await checkInvitees(tx, added, organizerId);

  let changed = added.length > 0;
  for (const row of current) {
    const keep = wanted.has(row.user_id);
    const online = wanted.get(row.user_id);
    const moved = keep && online !== Boolean(row.is_online);
    if (!keep || moved) changed = true;
    if (keep && !moved && !slotChanged) continue;
    await deactivateParticipant(tx, row.booking_participant_id, user.id);
    if (!keep) continue;
    await insertParticipant(tx, {
      ...row,
      ...(slotChanged ? { status: 'eingeladen', comment: null } : {}),
      is_online: online,
      created_by_id: user.id,
    });
  }
  for (const userId of added) {
    await insertParticipant(tx, {
      meeting_id: meetingId, user_id: userId, role: 'pflicht', status: 'eingeladen',
      is_online: wanted.get(userId), comment: null, created_by_id: user.id,
    });
  }
  return changed;
}

function slotText(roomName, start, end) {
  return `Raum ${roomName}, ${formatDay(start)} ${formatTimes(start, end)}`;
}

function ownerText(booking, user) {
  return booking.organizer_id === user.id ? '' : ` (Buchung von ${booking.organizer_name ?? 'gelöschtem Konto'})`;
}

function changeText(booking, input, oldRoom, newRoom, participantsChanged) {
  const before = slotText(oldRoom.name, booking.starts_at, booking.ends_at);
  if (oldRoom !== newRoom) return `${before} → ${slotText(newRoom.name, input.start, input.end)}`;
  if (formatDay(booking.starts_at) !== formatDay(input.start)) {
    return `${before} → ${formatDay(input.start)} ${formatTimes(input.start, input.end)}`;
  }
  if (+booking.starts_at !== +input.start || +booking.ends_at !== +input.end) {
    return `${before} → ${formatTimes(input.start, input.end)}`;
  }
  const changes = [
    (booking.title || DEFAULT_TITLE) !== input.title && 'Titel',
    participantsChanged && 'Teilnehmende',
    Boolean(booking.is_online) !== input.online && 'Videokonferenz',
  ].filter(Boolean);
  return changes.length ? `${before}: ${changes.join(', ')} geändert` : before;
}

export function createBookingsRouter(database, { clock = () => new Date() } = {}) {
  const router = Router();

  router.get('/', async (req, res) => {
    const from = isoDate(req.query.from, 'from');
    const to = isoDate(req.query.to, 'to');
    if (to <= from) throw invalidInput('to muss nach from liegen.');
    if (to - from > MAX_RANGE_MS) throw invalidInput('Der Zeitraum darf höchstens 800 Tage umfassen.');
    res.json(await loadBookings(database, 'b.starts_at < ? AND b.ends_at > ?', [to, from]));
  });

  router.post('/', async (req, res) => {
    const input = readInput(req);
    checkTime(input, clock());
    const booking = await database.transaction(async (tx) => {
      const room = requireRoom(await lockRooms(tx, [input.roomId]), input.roomId);
      await checkConflict(tx, input);
      checkSeats(room, input.inviteeIds);
      const meetingId = await insertVersion(tx, {
        meeting_id: 0, room_id: input.roomId, organizer_id: req.user.id, booking_series_id: null,
        starts_at: input.start, ends_at: input.end, title: input.title, description: null, guest_count: 0,
        note: null, is_online: input.online, status: 'geplant', created_by_id: req.user.id,
      });
      // The first version gives the meeting its permanent ID.
      await tx.execute('UPDATE bookings SET meeting_id = booking_id WHERE booking_id = ?', [meetingId]);
      await syncParticipants(tx, meetingId, req.user.id, input, req.user, false);
      await writeAudit(tx, req.user, 'booking_created', slotText(room.name, input.start, input.end));
      return loadBooking(tx, meetingId);
    });
    res.status(201).json(booking);
  });

  router.put('/:id', async (req, res) => {
    const meetingId = idParam(req);
    const input = readInput(req);
    const updated = await database.transaction(async (tx) => {
      const now = clock();
      const { booking, rooms } = await lockBooking(tx, meetingId, req.user, now, [input.roomId]);
      const startUnchanged = +booking.starts_at === +input.start;
      const timeChanged = !startUnchanged || +booking.ends_at !== +input.end;
      const roomChanged = booking.room_id !== input.roomId;
      if (timeChanged) checkTime(input, now, { startUnchanged });
      const room = roomChanged ? requireRoom(rooms, input.roomId) : rooms.get(input.roomId);
      if (timeChanged || roomChanged) await checkConflict(tx, input, meetingId);
      // An admin may have lowered the capacity since: unchanged or smaller groups stay editable.
      const [{ seated }] = await tx.execute(
        'SELECT COUNT(*) AS seated FROM booking_participants WHERE meeting_id = ? AND is_active = 1 AND is_online = 0',
        [meetingId]);
      if (roomChanged || input.inviteeIds.length > seated) checkSeats(room, input.inviteeIds);
      await replaceVersion(tx, booking, {
        room_id: input.roomId, starts_at: input.start, ends_at: input.end, title: input.title, is_online: input.online,
      }, req.user);
      const participantsChanged = await syncParticipants(
        tx, meetingId, booking.organizer_id, input, req.user, timeChanged || roomChanged);
      await writeAudit(tx, req.user, 'booking_changed',
        changeText(booking, input, rooms.get(booking.room_id), room, participantsChanged) + ownerText(booking, req.user));
      return loadBooking(tx, meetingId);
    });
    res.json(updated);
  });

  router.delete('/:id', async (req, res) => {
    const meetingId = idParam(req);
    await database.transaction(async (tx) => {
      const { booking, rooms } = await lockBooking(tx, meetingId, req.user, clock());
      await replaceVersion(tx, booking, { status: 'abgesagt' }, req.user);
      await writeAudit(tx, req.user, 'booking_cancelled',
        slotText(rooms.get(booking.room_id).name, booking.starts_at, booking.ends_at) + ownerText(booking, req.user));
    });
    res.status(204).end();
  });

  return router;
}
