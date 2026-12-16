import { Router } from 'express';
import { writeAudit } from './audit.js';
import { currentBooking } from './bookings.js';
import { isDuplicate } from './database.js';
import { HttpError, invalidInput, notFound } from './errors.js';
import { selectRooms, toRooms } from './rooms.js';
import { body, idParam, integer, text } from './validation.js';

function nameTaken(message = 'Es gibt bereits einen Raum mit diesem Namen.') {
  return new HttpError(409, 'NAME_TAKEN', message);
}

function readRoom(req) {
  const input = body(req);
  if (!Array.isArray(input.equipment) || input.equipment.length > 50) {
    throw invalidInput('equipment muss eine Liste mit höchstens 50 Einträgen sein.');
  }
  return {
    name: text(input.name, 'Name', 100),
    capacity: integer(input.capacity, 'Die Anzahl der Plätze', 1, 65535),
    floor: text(input.floor, 'Etage', 20),
    equipment: [...new Set(input.equipment.map((name) => text(name, 'Ausstattung', 100)))],
  };
}

function describe(room) {
  return `${room.name} (${room.floor}), ${room.capacity} Plätze`;
}

async function saveEquipment(tx, roomId, names) {
  const wanted = new Set();
  for (const name of names) {
    const [item] = await tx.execute('SELECT equipment_id FROM equipment WHERE name = ? AND is_active = 1', [name]);
    if (!item) throw invalidInput(`Die Ausstattung „${name}“ gibt es nicht.`);
    wanted.add(item.equipment_id);
  }
  const links = await tx.execute(
    'SELECT room_equipment_id, equipment_id, is_active FROM room_equipment WHERE room_id = ? ORDER BY is_active DESC', [roomId]);
  const done = new Set();
  for (const link of links) {
    // At most one active link per item; a former one is switched on again.
    const active = wanted.has(link.equipment_id) && !done.has(link.equipment_id);
    if (active) done.add(link.equipment_id);
    if (active !== Boolean(link.is_active)) {
      await tx.execute('UPDATE room_equipment SET is_active = ? WHERE room_equipment_id = ?', [active, link.room_equipment_id]);
    }
  }
  for (const equipmentId of wanted) {
    if (!done.has(equipmentId)) {
      await tx.execute('INSERT INTO room_equipment (room_id, equipment_id) VALUES (?, ?)', [roomId, equipmentId]);
    }
  }
}

async function loadRoom(tx, roomId) {
  return toRooms(await tx.execute(`${selectRooms} AND r.room_id = ? ORDER BY e.name`, [roomId]))[0];
}

async function lockRoom(tx, roomId) {
  const [room] = await tx.execute(
    'SELECT room_id, name, floor, capacity FROM rooms WHERE room_id = ? AND is_active = 1 FOR UPDATE', [roomId]);
  if (!room) throw notFound('ROOM_NOT_FOUND', 'Raum nicht gefunden.');
  return room;
}

export function createAdminRoomsRouter(database, { clock = () => new Date() } = {}) {
  const router = Router();

  router.post('/', async (req, res) => {
    const input = readRoom(req);
    const room = await database.transaction(async (tx) => {
      const [existing] = await tx.execute('SELECT room_id, is_active FROM rooms WHERE name = ? FOR UPDATE', [input.name]);
      if (existing?.is_active) throw nameTaken();
      let roomId = existing?.room_id;
      if (existing) {
        // Names are unique in the database, so a deleted room of that name is revived.
        await tx.execute('UPDATE rooms SET name = ?, capacity = ?, floor = ?, is_active = 1 WHERE room_id = ?',
          [input.name, input.capacity, input.floor, roomId]);
      } else {
        const result = await tx.execute('INSERT INTO rooms (name, capacity, floor) VALUES (?, ?, ?)',
          [input.name, input.capacity, input.floor]);
        roomId = result.insertId;
      }
      await saveEquipment(tx, roomId, input.equipment);
      await writeAudit(tx, req.user, 'room_created', describe(input));
      return loadRoom(tx, roomId);
    }).catch((error) => { throw isDuplicate(error) ? nameTaken() : error; });
    res.status(201).json(room);
  });

  router.put('/:id', async (req, res) => {
    const roomId = idParam(req);
    const input = readRoom(req);
    const room = await database.transaction(async (tx) => {
      await lockRoom(tx, roomId);
      const [other] = await tx.execute('SELECT is_active FROM rooms WHERE name = ? AND room_id <> ?', [input.name, roomId]);
      if (other) throw nameTaken(other.is_active ? undefined : 'Dieser Name gehört zu einem gelöschten Raum und ist noch vergeben.');
      await tx.execute('UPDATE rooms SET name = ?, capacity = ?, floor = ? WHERE room_id = ?',
        [input.name, input.capacity, input.floor, roomId]);
      await saveEquipment(tx, roomId, input.equipment);
      await writeAudit(tx, req.user, 'room_changed', describe(input));
      return loadRoom(tx, roomId);
    }).catch((error) => { throw isDuplicate(error) ? nameTaken() : error; });
    res.json(room);
  });

  router.delete('/:id', async (req, res) => {
    const roomId = idParam(req);
    await database.transaction(async (tx) => {
      // Creating a booking takes the same lock, so none can slip in here.
      const room = await lockRoom(tx, roomId);
      const [{ count }] = await tx.execute(
        `SELECT COUNT(*) AS count FROM bookings b WHERE b.room_id = ? AND ${currentBooking} AND b.ends_at > ?`,
        [roomId, clock()]);
      if (count > 0) {
        throw new HttpError(409, 'ROOM_HAS_BOOKINGS',
          `Raum ${room.name} hat noch ${count} ${count === 1 ? 'anstehende Buchung' : 'anstehende Buchungen'} und kann nicht gelöscht werden.`,
          { extra: { count } });
      }
      await tx.execute('UPDATE rooms SET is_active = 0 WHERE room_id = ?', [roomId]);
      await writeAudit(tx, req.user, 'room_deleted', `${room.name} (${room.floor ?? ''})`);
    });
    res.status(204).end();
  });

  return router;
}
