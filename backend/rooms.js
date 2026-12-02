import { Router } from 'express';
import { HttpError } from './errors.js';

// Active equipment is joined here so listing rooms takes only one DB round trip.
const selectRooms = `
  SELECT r.room_id, r.name, r.capacity, r.floor, e.name AS equipment_name
  FROM rooms r
  LEFT JOIN room_equipment re ON re.room_id = r.room_id AND re.is_active = 1
  LEFT JOIN equipment e ON e.equipment_id = re.equipment_id AND e.is_active = 1
  WHERE r.is_active = 1`;

function toRooms(rows) {
  const rooms = new Map();
  for (const row of rows) {
    if (!rooms.has(row.room_id)) {
      rooms.set(row.room_id, {
        id: row.room_id,
        name: row.name,
        capacity: row.capacity,
        floor: row.floor ?? '',
        equipment: [],
      });
    }
    const equipment = rooms.get(row.room_id).equipment;
    if (row.equipment_name && !equipment.includes(row.equipment_name)) {
      equipment.push(row.equipment_name);
    }
  }
  return [...rooms.values()];
}

function positiveInteger(value, name, max) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value) || Number(value) > max) {
    throw new HttpError(400, 'INVALID_INPUT', `${name} muss eine positive ganze Zahl bis ${max} sein.`);
  }
  return Number(value);
}

function equipmentNames(value) {
  if (value === undefined) return [];
  const values = Array.isArray(value) ? value : [value];
  if (values.length > 20 || values.some((name) =>
    typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 100)) {
    throw new HttpError(400, 'INVALID_INPUT', 'equipment erlaubt bis zu 20 Ausstattungsnamen mit jeweils 1 bis 100 Zeichen.');
  }
  return [...new Set(values.map((name) => name.trim()))];
}

export function createRoomsRouter(database) {
  const router = Router();

  router.get('/', async (req, res) => {
    if (Object.keys(req.query).some((key) => !['minCapacity', 'equipment'].includes(key))) {
      throw new HttpError(400, 'INVALID_INPUT', 'Erlaubte Filter: minCapacity, equipment.');
    }
    const minCapacity = req.query.minCapacity === undefined
      ? 0 : positiveInteger(req.query.minCapacity, 'minCapacity', 65535);
    const equipment = equipmentNames(req.query.equipment);
    // Each requested item must exist. Keep the display join above unfiltered so
    // matching rooms still include their complete equipment list in the response.
    const equipmentConditions = equipment.map(() => `
      AND EXISTS (
        SELECT 1 FROM room_equipment required_re
        JOIN equipment required_e ON required_e.equipment_id = required_re.equipment_id
        WHERE required_re.room_id = r.room_id AND required_re.is_active = 1
          AND required_e.is_active = 1 AND required_e.name = ?
      )`).join('');
    const rows = await database.execute(
      `${selectRooms} AND r.capacity >= ? ${equipmentConditions} ORDER BY r.name, r.room_id, e.name`,
      [minCapacity, ...equipment],
    );
    res.json(toRooms(rows));
  });

  router.get('/:id', async (req, res) => {
    const id = positiveInteger(req.params.id, 'id', 4294967295);
    const rows = await database.execute(
      `${selectRooms} AND r.room_id = ? ORDER BY e.name`,
      [id],
    );
    const [room] = toRooms(rows);
    if (!room) throw new HttpError(404, 'ROOM_NOT_FOUND', 'Raum nicht gefunden.');
    res.json(room);
  });

  return router;
}
