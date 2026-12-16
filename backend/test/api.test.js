import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';
import { createDatabase } from '../database.js';
import { passwordMark } from '../passwords.js';
import { planDemo } from '../demo/plan.js';
import { addDays, localDate, localParts, withinOpeningHours } from '../time.js';

const silentLogger = { error() {}, warn() {} };
const env = { SESSION_SECRET: 'unit-test-secret' };
const signature = createHmac('sha256', env.SESSION_SECRET).update('sid').digest('base64').replace(/=+$/, '');
const cookie = `raumbuchung.sid=${encodeURIComponent(`s:sid.${signature}`)}`;
const account = {
  user_id: 1, email: 'a@firma.de', password_hash: 'hash', first_name: 'Anna', last_name: 'Beispiel',
  is_active: 1, department: 'IT', is_admin: 0,
};

/** Answers the session lookup for a signed-in user; everything else goes to `execute`. */
function signedInDatabase(execute) {
  return {
    async execute(sql, params) {
      if (/\bsessions\b/.test(sql)) {
        return [{ data: JSON.stringify({ cookie: {}, userId: 1, mark: passwordMark('hash') }) }];
      }
      if (/FROM users u/.test(sql)) return [account];
      return execute(sql, params);
    },
  };
}

// The agent sends the session cookie with every request.
function signedIn(app) {
  return request.agent(app).set('Cookie', cookie);
}

function fixture(rows = []) {
  const calls = [];
  const database = signedInDatabase(async (sql, params) => {
    calls.push({ sql, params });
    return rows;
  });
  return { app: createApp({ database, logger: silentLogger, env }), calls };
}

test('health, config and static pages work without DB configuration; the API returns a safe 503', async () => {
  const database = createDatabase({});
  const app = createApp({ database, logger: silentLogger, env: {} });
  const health = await request(app).get('/api/health').expect(200);
  assert.equal(health.body.status, 'ok');
  assert.equal(typeof health.body.uptime, 'number');
  await request(app).get('/').expect(200).expect('Content-Type', /html/);
  await request(app).get('/kalender').expect(200).expect('Content-Type', /html/);
  await request(app).get('/chunk-OLD.js').expect(404).expect('Content-Type', /plain/);
  const result = await request(app).post('/api/auth/login').send({ email: 'a@firma.de', password: 'x' }).expect(503);
  assert.deepEqual(result.body, {
    error: { code: 'DATABASE_UNAVAILABLE', message: 'Die Datenbank ist derzeit nicht verfügbar.' },
  });
  const config = await request(app).get('/api/config').expect(200);
  assert.deepEqual(config.body, { demoMode: false });
  await request(app).get('/api/rooms').expect(401);
  await database.close();
});

test('rooms match the frontend DTO, including empty floors and deduplicated equipment', async () => {
  const { app, calls } = fixture([
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Whiteboard' },
    { room_id: 2, name: 'B_01', capacity: 4, floor: null, equipment_name: null },
  ]);
  const result = await signedIn(app).get('/api/rooms').expect(200);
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
  await signedIn(app).get('/api/rooms?minCapacity=20').expect(200);
  assert.deepEqual(calls[0].params, [20]);
  assert.match(calls[0].sql, /r.capacity >= \?/);
  const result = await signedIn(app).get('/api/rooms/7').expect(200);
  assert.equal(result.body.id, 7);
  assert.deepEqual(calls[1].params, [7]);
  assert.match(calls[1].sql, /r.room_id = \?/);
});

test('empty room list returns an array; missing or inactive room returns 404', async () => {
  const { app } = fixture();
  const list = await signedIn(app).get('/api/rooms').expect(200);
  assert.deepEqual(list.body, []);
  const missing = await signedIn(app).get('/api/rooms/99').expect(404);
  assert.equal(missing.body.error.code, 'ROOM_NOT_FOUND');
});

test('equipment filters combine with capacity and preserve the complete room equipment', async () => {
  const { app, calls } = fixture([
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Beamer' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Telefon' },
    { room_id: 1, name: 'A_01', capacity: 12, floor: 'EG', equipment_name: 'Whiteboard' },
  ]);
  const result = await signedIn(app)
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
  await signedIn(app).get('/api/rooms').query({ equipment: [` ${name} `, name] }).expect(200);
  assert.deepEqual(calls[0].params, [0, name]);
  assert.equal((calls[0].sql.match(/AND EXISTS/g) || []).length, 1);
  assert.ok(!calls[0].sql.includes(name));
});

test('unknown equipment returns an empty room list', async () => {
  const { app, calls } = fixture();
  const result = await signedIn(app).get('/api/rooms?equipment=Unbekannt').expect(200);
  assert.deepEqual(result.body, []);
  assert.deepEqual(calls[0].params, [0, 'Unbekannt']);
});

for (const equipment of ['', '   ', 'x'.repeat(101), ['Beamer', ''], Array(21).fill('Beamer')]) {
  test(`invalid equipment filter ${JSON.stringify(equipment).slice(0, 60)} is rejected`, async () => {
    const { app, calls } = fixture();
    const result = await signedIn(app).get('/api/rooms').query({ equipment }).expect(400);
    assert.equal(result.body.error.code, 'INVALID_INPUT');
    assert.equal(calls.length, 0);
  });
}

test('equipment filter accepts the documented name and count limits', async () => {
  const { app, calls } = fixture();
  const names = ['x'.repeat(100), ...Array.from({ length: 19 }, (_, i) => `Merkmal ${i}`)];
  await signedIn(app).get('/api/rooms').query({ equipment: names }).expect(200);
  assert.deepEqual(calls[0].params, [0, ...names]);
});

for (const query of ['0', '-1', '1.5', 'abc', '', '65536', '1e2', '1&minCapacity=2', '1%20OR%201=1']) {
  test(`invalid minCapacity=${query} is rejected before database access`, async () => {
    const { app, calls } = fixture();
    const result = await signedIn(app).get(`/api/rooms?minCapacity=${query}`).expect(400);
    assert.equal(result.body.error.code, 'INVALID_INPUT');
    assert.equal(calls.length, 0);
  });
}

for (const id of ['0', '-1', '1.5', 'abc', '4294967296', '1%20OR%201=1']) {
  test(`invalid room ID ${id} is rejected before database access`, async () => {
    const { app, calls } = fixture();
    await signedIn(app).get(`/api/rooms/${id}`).expect(400);
    assert.equal(calls.length, 0);
  });
}

test('unsupported filters are rejected rather than silently ignored', async () => {
  const { app, calls } = fixture();
  await signedIn(app).get('/api/rooms?capacity=10').expect(400);
  assert.equal(calls.length, 0);
});

test('unknown API routes return JSON rather than the SPA', async () => {
  const { app } = fixture();
  const result = await signedIn(app).get('/api/missing').expect(404).expect('Content-Type', /json/);
  assert.equal(result.body.error.code, 'NOT_FOUND');
});

test('malformed and oversized JSON return consistent API errors', async () => {
  const { app } = fixture();
  const invalid = await signedIn(app).post('/api/rooms').set('Content-Type', 'application/json').send('{').expect(400);
  assert.equal(invalid.body.error.code, 'INVALID_JSON');
  const large = await signedIn(app).post('/api/rooms').send({ value: 'x'.repeat(110_000) }).expect(413);
  assert.equal(large.body.error.code, 'PAYLOAD_TOO_LARGE');
});

test('unexpected errors are logged internally without exposing SQL or credentials', async () => {
  const errors = [];
  const failure = new Error('SELECT secret FROM database; password=secret');
  const app = createApp({
    database: signedInDatabase(async () => { throw failure; }),
    env,
    logger: { error(error) { errors.push(error); } },
  });
  const result = await signedIn(app).get('/api/rooms').expect(500);
  assert.deepEqual(result.body, { error: { code: 'INTERNAL_ERROR', message: 'Interner Serverfehler.' } });
  assert.deepEqual(errors, [failure]);
});

test('every data endpoint requires a session, administration requires the admin role', async () => {
  const { app, calls } = fixture();
  for (const path of ['auth/me', 'rooms', 'rooms/1', 'people', 'bookings', 'invitations', 'admin/users', 'admin/audit', 'admin/options']) {
    const result = await request(app).get(`/api/${path}`).expect(401);
    assert.equal(result.body.error.code, 'UNAUTHENTICATED');
  }
  for (const path of ['options', 'users', 'audit']) {
    const result = await signedIn(app).get(`/api/admin/${path}`).expect(403);
    assert.equal(result.body.error.code, 'FORBIDDEN');
  }
  assert.equal(calls.length, 0);
});

test('demo accounts are only revealed in demo mode', async () => {
  const database = signedInDatabase(async () => []);
  const on = await request(createApp({ database, env: { ...env, DEMO_MODE: 'true' } })).get('/api/config').expect(200);
  assert.equal(on.body.demoMode, true);
  assert.equal(on.body.demoPassword, 'demo');
  assert.deepEqual(on.body.demoAccounts.map((entry) => entry.label), ['Administrator', 'Mitarbeiter', 'gesperrtes Konto']);
  for (const value of [undefined, 'false', '1', '']) {
    const off = await request(createApp({ database, env: { ...env, DEMO_MODE: value } })).get('/api/config').expect(200);
    assert.deepEqual(off.body, { demoMode: false });
  }
});

test('foreign origins and other content types are refused for writes', async () => {
  const { app } = fixture();
  const logout = () => request(app).post('/api/auth/logout');
  for (const origin of ['https://evil.example', 'null', 'http://localhost.evil.example']) {
    const result = await logout().set('Origin', origin).expect(403);
    assert.equal(result.body.error.code, 'FORBIDDEN_ORIGIN');
  }
  await logout().set('Origin', 'http://localhost:4200').expect(204);
  await logout().set('Host', 'raum.example').set('Origin', 'https://raum.example').expect(204);
  await logout().expect(204);
  const form = await request(app).post('/api/auth/login').type('form').send('email=a&password=b').expect(415);
  assert.equal(form.body.error.code, 'UNSUPPORTED_MEDIA_TYPE');

  const production = createApp({
    database: signedInDatabase(async () => []), env: { ...env, NODE_ENV: 'production', APP_ORIGIN: 'https://raum.example' },
  });
  await request(production).post('/api/auth/logout').set('Origin', 'http://localhost:4200').expect(403);
  await request(production).post('/api/auth/logout').set('Origin', 'https://raum.example').expect(204);
});

test('production with a database refuses to start without SESSION_SECRET', () => {
  const production = { NODE_ENV: 'production', DB_USER: 'x', DB_NAME: 'x' };
  assert.throws(() => createApp({ database: createDatabase({}), env: production }), /SESSION_SECRET/);
});

test('security headers are set for pages and API', async () => {
  const { app } = fixture();
  for (const path of ['/', '/api/health']) {
    const { headers } = await request(app).get(path).expect(200);
    assert.match(headers['content-security-policy'], /default-src 'self'/);
    assert.equal(headers['x-content-type-options'], 'nosniff');
    assert.equal(headers['x-frame-options'], 'DENY');
    assert.equal(headers['x-powered-by'], undefined);
  }
});

test('opening hours follow German local time in summer and winter', () => {
  assert.equal(localDate('2026-12-16', '07:00').toISOString(), '2026-12-16T06:00:00.000Z');
  assert.equal(localDate('2026-07-16', '07:00').toISOString(), '2026-07-16T05:00:00.000Z');
  assert.equal(localParts(new Date('2026-12-31T23:30:00Z')).day, '2027-01-01');
  assert.equal(addDays('2027-03-27', 2), '2027-03-29');
  const open = (day, from, to) => withinOpeningHours(localDate(day, from), localDate(day, to));
  assert.ok(open('2026-12-16', '07:00', '19:00'));
  assert.ok(open('2026-07-16', '07:00', '19:00'));
  assert.ok(!open('2026-07-16', '06:59', '08:00'));
  assert.ok(!open('2026-07-16', '18:00', '19:01'));
  assert.ok(!open('2026-12-19', '10:00', '11:00'));
  assert.ok(!withinOpeningHours(localDate('2026-12-16', '18:00'), localDate('2026-12-17', '08:00')));
});

test('demo data obeys the booking rules on every day, including weekends and clock changes', () => {
  for (let day = 0; day < 370; day += 1) {
    const now = new Date(Date.UTC(2026, 11, 1 + day, (day * 5) % 24, 7));
    const { meetings, audit } = planDemo(now); // throws on overlaps and other broken rules
    assert.ok(audit.every((entry) => entry.at < now));
    const open = (user) => meetings.filter((meeting) => meeting.start > now && !meeting.cancelled
      && meeting.people.some((person) => person.user === user && person.status === 'eingeladen'));
    assert.ok(open('felix').length > 0 && open('harald').length > 0);
  }
});
