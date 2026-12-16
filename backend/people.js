import { Router } from 'express';

export function createPeopleRouter(database) {
  const router = Router();
  router.get('/', async (req, res) => {
    const rows = await database.execute(`
      SELECT u.user_id, u.first_name, u.last_name, COALESCE(d.name, '') AS department
      FROM users u LEFT JOIN departments d ON d.department_id = u.department_id
      WHERE u.is_active = 1 AND u.user_id <> ?
      ORDER BY u.last_name, u.first_name, u.user_id`, [req.user.id]);
    res.json(rows.map((row) => ({
      id: row.user_id,
      name: `${row.first_name} ${row.last_name}`,
      department: row.department,
    })));
  });
  return router;
}
