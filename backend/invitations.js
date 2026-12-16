import { Router } from 'express';
import { currentBooking, deactivateParticipant, insertParticipant } from './bookings.js';
import { HttpError, notFound } from './errors.js';
import { body, idParam, oneOf } from './validation.js';

const VISIBLE_AFTER_END_MS = 30 * 24 * 60 * 60 * 1000;
const STATUS = { eingeladen: 'open', angenommen: 'accepted', abgelehnt: 'declined' };
const STORED_STATUS = { accepted: 'angenommen', declined: 'abgelehnt' };

// A reply is stored as a new row, so the time of the invitation itself is that
// of the latest row with status 'eingeladen'.
async function loadInvitations(db, userId, condition, params) {
  const rows = await db.execute(`
    SELECT b.meeting_id, b.title, b.room_id, b.starts_at, b.ends_at, p.status, u.first_name, u.last_name,
           COALESCE((
             SELECT MAX(i.created_at) FROM booking_participants i
             WHERE i.meeting_id = p.meeting_id AND i.user_id = p.user_id AND i.status = 'eingeladen'
           ), p.created_at) AS invited_at
    FROM booking_participants p
    JOIN bookings b ON b.meeting_id = p.meeting_id
    JOIN rooms r ON r.room_id = b.room_id
    LEFT JOIN users u ON u.user_id = b.organizer_id
    WHERE p.user_id = ? AND p.is_active = 1 AND ${currentBooking} AND ${condition}
    ORDER BY b.starts_at, b.meeting_id`, [userId, ...params]);
  return rows.map((row) => ({
    id: row.meeting_id,
    fromName: row.first_name ? `${row.first_name} ${row.last_name}` : 'Gelöschtes Konto',
    title: row.title || 'Besprechung',
    roomId: row.room_id,
    start: row.starts_at,
    end: row.ends_at,
    createdAt: row.invited_at,
    status: STATUS[row.status],
  }));
}

export function createInvitationsRouter(database, { clock = () => new Date() } = {}) {
  const router = Router();

  router.get('/', async (req, res) => {
    const earliestEnd = new Date(clock().getTime() - VISIBLE_AFTER_END_MS);
    res.json(await loadInvitations(database, req.user.id, 'b.ends_at >= ?', [earliestEnd]));
  });

  router.put('/:id', async (req, res) => {
    const meetingId = idParam(req);
    const status = STORED_STATUS[oneOf(body(req).status, 'status', Object.keys(STORED_STATUS))];
    const invitation = await database.transaction(async (tx) => {
      // Same order as a booking change: first the booking, then its participants.
      const [booking] = await tx.execute(
        `SELECT b.ends_at FROM bookings b WHERE b.meeting_id = ? AND ${currentBooking} FOR UPDATE`, [meetingId]);
      const [participant] = booking ? await tx.execute(
        'SELECT * FROM booking_participants WHERE meeting_id = ? AND user_id = ? AND is_active = 1 FOR UPDATE',
        [meetingId, req.user.id]) : [];
      if (!participant) throw notFound('INVITATION_NOT_FOUND', 'Diese Einladung gibt es nicht mehr.');
      if (booking.ends_at <= clock()) {
        throw new HttpError(409, 'BOOKING_PAST', 'Der Termin ist bereits vorbei.');
      }
      if (participant.status !== status) {
        await deactivateParticipant(tx, participant.booking_participant_id, req.user.id);
        await insertParticipant(tx, { ...participant, status, created_by_id: req.user.id });
      }
      const [updated] = await loadInvitations(tx, req.user.id, 'b.meeting_id = ?', [meetingId]);
      return updated;
    });
    res.json(invitation);
  });

  return router;
}
