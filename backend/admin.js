import { Router } from 'express';
import { createAdminRoomsRouter } from './admin-rooms.js';
import { createAdminUsersRouter } from './admin-users.js';
import { createAuditRouter } from './audit.js';

// Always offered, so a new room can be the first one on its floor.
const USUAL_FLOORS = ['UG', 'EG', '1. OG', '2. OG', '3. OG'];

export function createAdminRouter(database, options) {
  const router = Router();

  router.get('/options', async (req, res) => {
    const departments = await database.execute('SELECT name FROM departments WHERE is_active = 1 ORDER BY name');
    const equipment = await database.execute('SELECT name FROM equipment WHERE is_active = 1 ORDER BY name');
    const floors = await database.execute(
      "SELECT DISTINCT floor FROM rooms WHERE is_active = 1 AND floor IS NOT NULL AND floor <> '' ORDER BY floor");
    res.json({
      departments: departments.map((row) => row.name),
      equipment: equipment.map((row) => row.name),
      floors: [...new Set([...USUAL_FLOORS, ...floors.map((row) => row.floor)])],
    });
  });
  router.use('/rooms', createAdminRoomsRouter(database, options));
  router.use('/users', createAdminUsersRouter(database));
  router.use('/audit', createAuditRouter(database));
  return router;
}
