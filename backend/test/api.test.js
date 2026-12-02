import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { createDatabase } from '../database.js';

const silentLogger = { error() {} };

function fixture(rows = []) {
  const calls = [];
  const database = {
    async execute(sql, params) {
      calls.push({ sql, params });
      return rows;
    },
  };
  return { app: createApp({ database, logger: silentLogger }), calls };
}

test('health and static pages work without DB configuration; room API returns a safe 503', async () => {
  const database = createDatabase({});
  const app = createApp({ database, logger: silentLogger });
  const health = await request(app).get('/api/health').expect(200);
  assert.equal(health.body.status, 'ok');
  assert.equal(typeof health.body.uptime, 'number');
  await request(app).get('/').expect(200).expect('Content-Type', /html/);
  await request(app).get('/kalender').expect(200).expect('Content-Type', /html/);
  const result = await request(app).get('/api/rooms').expect(503);
  assert.deepEqual(result.body, {
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Die Datenbank ist derzeit nicht verfügbar.' },
  });
  await database.close();
});

test('rooms match the frontend DTO, including empty floors and deduplicated equipment', async () => {
  const { app, calls } = fixture([
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Whiteboard' },
    { room_id: 2, name: 'B_01', capacity: 4, floor: null, equipment_name: null },
  ]);
  const result = await request(app).get('/api/rooms').expect(200);
  assert.deepEqual(result.body, [
    { id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment: ['Beamer', 'Whiteboard'] },
    { id: 2, name: 'B_01', capacity: 4, floor: '', equipment: [] },
  ]);
  assert.equal(calls.length, 1);
  // Soft-deleted rooms, equipment and links must be excluded in SQL.
  for (const predicate of ['r.is_active = 1', 're.is_active = 1', 'e.is_active = 1']) {
    assert.ok(calls[0].sql.includes(predicate));
  }
});

test('capacity filter and room IDs are passed separately from SQL', async () => {
  const { app, calls } = fixture([
    { room_id: 7, name: 'C_01', capacity: 60, floor: 'EG', equipment_name: null },
  ]);
  await request(app).get('/api/rooms?minCapacity=20').expect(200);
  assert.deepEqual(calls[0].params, [20]);
  assert.match(calls[0].sql, /r.capacity >= \?/);
  const result = await request(app).get('/api/rooms/7').expect(200);
  assert.equal(result.body.id, 7);
  assert.deepEqual(calls[1].params, [7]);
  assert.match(calls[1].sql, /r.room_id = \?/);
});

test('empty room list returns an array; missing or inactive room returns 404', async () => {
  const { app } = fixture();
  const list = await request(app).get('/api/rooms').expect(200);
  assert.deepEqual(list.body, []);
  const missing = await request(app).get('/api/rooms/99').expect(404);
  assert.equal(missing.body.error.code, 'ROOM_NOT_FOUND');
});

test('equipment filters combine with capacity and preserve the complete room equipment', async () => {
  const { app, calls } = fixture([
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Telefon' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Whiteboard' },
  ]);
  const result = await request(app)
    .get('/api/rooms?minCapacity=10&equipment=Beamer&equipment=Whiteboard').expect(200);
  assert.deepEqual(result.body[0].equipment, ['Beamer', 'Telefon', 'Whiteboard']);
  assert.deepEqual(calls[0].params, [10, 'Beamer', 'Whiteboard']);
  assert.equal((calls[0].sql.match(/AND EXISTS/g) || []).length, 2);
  assert.ok(calls[0].sql.includes('required_re.room_id = r.room_id'));
  assert.ok(calls[0].sql.includes('required_re.is_active = 1'));
  assert.ok(calls[0].sql.includes('required_e.is_active = 1'));
});

test('equipment names are trimmed, deduplicated and passed as SQL parameters', async () => {
  const { app, calls } = fixture();
  const name = "Beamer' OR 1=1 --";
  await request(app).get('/api/rooms').query({ equipment: [` ${name} `, name] }).expect(200);
  assert.deepEqual(calls[0].params, [0, name]);
  assert.equal((calls[0].sql.match(/AND EXISTS/g) || []).length, 1);
  assert.ok(!calls[0].sql.includes(name));
});

test('unknown equipment returns an empty room list', async () => {
  const { app, calls } = fixture();
  const result = await request(app).get('/api/rooms?equipment=Unbekannt').expect(200);
  assert.deepEqual(result.body, []);
  assert.deepEqual(calls[0].params, [0, 'Unbekannt']);
});

for (const equipment of ['', '   ', 'x'.repeat(101), ['Beamer', ''], Array(21).fill('Beamer')]) {
  test(`invalid equipment filter ${JSON.stringify(equipment).slice(0, 60)} is rejected`, async () => {
    const { app, calls } = fixture();
    const result = await request(app).get('/api/rooms').query({ equipment }).expect(400);
    assert.equal(result.body.error.code, 'INVALID_INPUT');
    assert.equal(calls.length, 0);
  });
}

test('equipment filter accepts the documented name and count limits', async () => {
  const { app, calls } = fixture();
  const names = ['x'.repeat(100), ...Array.from({ length: 19 }, (_, i) => `Merkmal ${i}`)];
  await request(app).get('/api/rooms').query({ equipment: names }).expect(200);
  assert.deepEqual(calls[0].params, [0, ...names]);
});

for (const query of ['0', '-1', '1.5', 'abc', '', '65536', '1e2', '1&minCapacity=2', '1%20OR%201=1']) {
  test(`invalid minCapacity=${query} is rejected before database access`, async () => {
    const { app, calls } = fixture();
    const result = await request(app).get(`/api/rooms?minCapacity=${query}`).expect(400);
    assert.equal(result.body.error.code, 'INVALID_INPUT');
    assert.equal(calls.length, 0);
  });
}

for (const id of ['0', '-1', '1.5', 'abc', '4294967296', '1%20OR%201=1']) {
  test(`invalid room ID ${id} is rejected before database access`, async () => {
    const { app, calls } = fixture();
    await request(app).get(`/api/rooms/${id}`).expect(400);
    assert.equal(calls.length, 0);
  });
}

test('unsupported filters are rejected rather than silently ignored', async () => {
  const { app, calls } = fixture();
  await request(app).get('/api/rooms?capacity=10').expect(400);
  assert.equal(calls.length, 0);
});

test('unknown API routes return JSON rather than the SPA', async () => {
  const { app } = fixture();
  const result = await request(app).get('/api/missing').expect(404).expect('Content-Type', /json/);
  assert.equal(result.body.error.code, 'NOT_FOUND');
});

test('malformed and oversized JSON return consistent API errors', async () => {
  const { app } = fixture();
  const invalid = await request(app).post('/api/rooms').set('Content-Type', 'application/json').send('{').expect(400);
  assert.equal(invalid.body.error.code, 'INVALID_JSON');
  const large = await request(app).post('/api/rooms').send({ value: 'x'.repeat(110_000) }).expect(413);
  assert.equal(large.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('unexpected errors are logged internally without exposing SQL or credentials', async () => {
  const errors = [];
  const failure = new Error('SELECT secret FROM database; password=secret');
  const app = createApp({
    database: { async execute() { throw failure; } },
    logger: { error(error) { errors.push(error); } },
  });
  const result = await request(app).get('/api/rooms').expect(500);
  assert.deepEqual(result.body, { error: { code: 'INTERNAL_ERROR', message: 'Interner Serverfehler.' } });
  assert.deepEqual(errors, [failure]);
});
