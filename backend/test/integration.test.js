import '../env.js';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { after, before, beforeEach, describe, test } from 'node:test';
import mariadb from 'mariadb';
import request from 'supertest';
import { createApp } from '../app.js';
import { connectionOptions, createDatabase } from '../database.js';
import { resetDemo } from '../demo/reset.js';
import { localDate } from '../time.js';

// Everything in the test database is deleted, so it must never be the real one.
const testName = process.env.TEST_DB_NAME;
function skipReason() {
  if (!testName || !process.env.DB_USER) return 'TEST_DB_NAME und DB_USER sind nicht gesetzt (siehe backend/.env.example)';
  if (testName === process.env.DB_NAME || !/^\w*test\w*$/i.test(testName)) {
    return 'TEST_DB_NAME muss "test" enthalten und sich von DB_NAME unterscheiden';
  }
  return false;
}

async function buildSchema(env) {
  const connection = await mariadb.createConnection({ ...connectionOptions(env), multipleStatements: true });
  try {
    const tables = await connection.query('SHOW TABLES');
    const names = tables.map((row) => `\`${Object.values(row)[0]}\``);
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    if (names.length) await connection.query(`DROP TABLE ${names.join(', ')}`);
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');
    const run = async (file) => {
      const sql = await fs.readFile(new URL(`../../db/${file}`, import.meta.url), 'utf8');
      await connection.query(sql.replace(/\braumbuchung\b/g, testName));
      const [{ name }] = await connection.query('SELECT DATABASE() AS name');
      assert.equal(name, testName);
    };
    await run('010_init_db.sql');
    for (const file of ['021_seed_roles', '022_seed_departments', '023_seed_users', '024_seed_rooms', '025_seed_equipment',
      '026_seed_room_equipment', '027_seed_booking_series', '028_seed_bookings', '029_seed_booking_participants']) {
      await run(`${file}.sql`);
    }
    await run('030_app.sql');
    await run('030_app.sql'); // must be repeatable
  } finally {
    await connection.end();
  }
}

const ADMIN = 'felix.brandt@firma.de';
const USER = 'harald.weizmann@firma.de';
const OTHER = 'claudia.meyer@firma.de';

describe('API with MariaDB', { skip: skipReason() }, () => {
  const env = { ...process.env, DB_NAME: testName, SESSION_SECRET: 'integration-secret', NODE_ENV: 'test', APP_ORIGIN: '' };
  const errors = [];
  let database;
  let app;
  let now;

  const at = (day, time) => localDate(day, time).toISOString();
  const row = async (sql, params) => (await database.execute(sql, params))[0];
  const lastAudit = () => row('SELECT user_name, action, details FROM audit_log ORDER BY audit_log_id DESC LIMIT 1');
  const userId = async (email) => (await row('SELECT user_id FROM users WHERE email = ?', [email])).user_id;

  async function signIn(email = USER, password = 'demo', target = app) {
    const agent = request.agent(target);
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  }

  function draft(changes = {}) {
    return {
      roomId: 1, start: at('2027-02-10', '10:00'), end: at('2027-02-10', '11:00'), title: 'Test',
      inviteeIds: [], online: false, onlineInviteeIds: [], ...changes,
    };
  }

  async function expectError(call, status, code) {
    const result = await call;
    assert.equal(result.status, status, JSON.stringify(result.body));
    assert.equal(result.body.error.code, code);
    assert.ok(result.body.error.message);
    return result.body.error;
  }

  before(async () => {
    await buildSchema(env);
    database = createDatabase(env);
    app = createApp({ database, env, clock: () => now, failureLimit: 1000, logger: { warn() {}, error(error) { errors.push(error); } } });
  });

  beforeEach(async () => {
    now = localDate('2027-02-08', '08:00'); // a Monday
    await resetDemo(database, now);
    for (const table of ['booking_participants', 'bookings', 'audit_log']) await database.execute(`DELETE FROM ${table}`);
    errors.length = 0;
  });

  after(async () => {
    await database?.close();
  });

  test('login, session, remember and logout', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/auth/login').set('User-Agent', 'Mozilla/5.0 Firefox/140.0')
      .send({ email: ` ${ADMIN.toUpperCase()} `, password: 'demo' }).expect(200);
    assert.deepEqual(login.body.user, {
      id: 6, name: 'Felix Brandt', firstName: 'Felix', lastName: 'Brandt', email: ADMIN, department: 'IT', role: 'admin',
    });
    const [cookie] = login.headers['set-cookie'];
    assert.match(cookie, /^raumbuchung\.sid=.*HttpOnly; SameSite=Lax/);
    assert.doesNotMatch(cookie, /Expires|Secure/);
    assert.deepEqual({ ...await lastAudit() }, { user_name: 'Felix Brandt', action: 'login', details: 'Browser Firefox' });
    const lastLogin = (await agent.get('/api/admin/users')).body.find((user) => user.id === 6).lastLogin;
    assert.ok(Math.abs(Date.parse(lastLogin) - Date.now()) < 10_000);
    assert.deepEqual((await agent.get('/api/auth/me').expect(200)).body, login.body);
    await agent.post('/api/auth/logout').expect(204);
    assert.equal((await lastAudit()).action, 'logout');
    await expectError(agent.get('/api/auth/me'), 401, 'UNAUTHENTICATED');

    const remembered = await request(app).post('/api/auth/login').set('X-Forwarded-Proto', 'https')
      .send({ email: USER, password: 'demo', remember: true }).expect(200);
    assert.match(remembered.headers['set-cookie'][0], /Expires=.*Secure/);
    const { expires } = await row('SELECT MAX(expires) AS expires FROM sessions');
    assert.ok(Math.abs(expires - Date.now() / 1000 - 30 * 86400) < 10);
  });

  for (const email of [USER, 'niemand@firma.de']) {
    test(`wrong passwords warn and then lock ${email}`, async () => {
      const attempt = (password) => request(app).post('/api/auth/login').send({ email, password });
      for (const remaining of [undefined, undefined, 2, 1]) {
        const error = await expectError(attempt('falsch'), 401, 'INVALID_CREDENTIALS');
        assert.equal(error.remainingAttempts, remaining);
      }
      const error = await expectError(attempt('falsch'), 423, 'ACCOUNT_LOCKED');
      assert.ok(Math.abs(Date.parse(error.lockedUntil) - Date.now() - 15 * 60_000) < 10_000);
      await expectError(attempt('demo'), 423, 'ACCOUNT_LOCKED');
    });
  }

  test('parallel guesses cannot exceed the limit; an expired lock starts over', async () => {
    const attempt = (password) => request(app).post('/api/auth/login').send({ email: USER, password });
    const results = await Promise.all(Array.from({ length: 8 }, () => attempt('falsch')));
    assert.equal(results.filter((result) => result.status === 401).length, 4);
    await database.execute('UPDATE users SET locked_until = ? WHERE email = ?', [new Date(Date.now() - 2000), USER]);
    await expectError(attempt('falsch'), 401, 'INVALID_CREDENTIALS');
    await attempt('demo').expect(200);
    assert.equal((await row('SELECT failed_login_count AS n FROM users WHERE email = ?', [USER])).n, 0);
  });

  test('a disabled account is only revealed with the right password', async () => {
    const attempt = (password) => request(app).post('/api/auth/login').send({ email: 'jonas.pfeiffer@firma.de', password });
    await expectError(attempt('demo'), 403, 'ACCOUNT_DISABLED');
    await expectError(attempt('falsch'), 401, 'INVALID_CREDENTIALS');
  });

  test('many failures from one address are slowed down', async () => {
    const limited = createApp({ database, env, failureLimit: 2 });
    const attempt = (email) => request(limited).post('/api/auth/login').send({ email, password: 'falsch' });
    await attempt('a@x.de').expect(401);
    await attempt('b@x.de').expect(401);
    await expectError(attempt('c@x.de'), 429, 'TOO_MANY_REQUESTS');
  });

  test('password change keeps this session and ends the others', async () => {
    const agent = await signIn();
    const other = await signIn();
    const change = (currentPassword, newPassword) => agent.post('/api/auth/password').send({ currentPassword, newPassword });
    await expectError(change('falsch', 'neues-passwort'), 400, 'WRONG_PASSWORD');
    await expectError(change('demo', 'kurz'), 400, 'INVALID_INPUT');
    await change('demo', 'neues-passwort').expect(204);
    await agent.get('/api/auth/me').expect(200);
    await other.get('/api/auth/me').expect(401);
    await request(app).post('/api/auth/login').send({ email: USER, password: 'demo' }).expect(401);
    await signIn(USER, 'neues-passwort');
  });

  test('locking, role changes and password resets take effect at once', async () => {
    const admin = await signIn(ADMIN);
    const user = await signIn();
    const id = await userId(USER);
    await expectError(user.get('/api/admin/users'), 403, 'FORBIDDEN');
    const data = { firstName: 'Harald', lastName: 'Weizmann', email: USER, department: 'Buchhaltung', role: 'admin' };
    const promoted = await admin.put(`/api/admin/users/${id}`).send(data).expect(200);
    assert.equal(promoted.body.role, 'admin');
    assert.equal((await lastAudit()).details, 'Harald Weizmann: Nutzer → Admin');
    await user.get('/api/admin/users').expect(200);
    await admin.put(`/api/admin/users/${id}`).send({ ...data, role: 'nutzer' }).expect(200);
    await user.get('/api/admin/users').expect(403);

    const locked = await admin.put(`/api/admin/users/${id}/active`).send({ active: false }).expect(200);
    assert.equal(locked.body.active, false);
    await user.get('/api/auth/me').expect(401);
    await admin.put(`/api/admin/users/${id}/active`).send({ active: true }).expect(200);
    assert.equal((await lastAudit()).details, 'Harald Weizmann: Konto entsperrt');
    await user.get('/api/auth/me').expect(401);

    const again = await signIn();
    const reset = await admin.post(`/api/admin/users/${id}/password`).expect(200);
    assert.match(reset.body.initialPassword, /^[a-z2-9]{4}(-[a-z2-9]{4}){2}$/);
    assert.equal((await lastAudit()).action, 'password_reset');
    await again.get('/api/auth/me').expect(401);
    await signIn(USER, reset.body.initialPassword);
  });

  test('user administration: create, duplicates, own account', async () => {
    const admin = await signIn(ADMIN);
    const data = { firstName: 'Nina', lastName: 'Neu', email: 'Nina.Neu@firma.de', department: 'IT', role: 'nutzer' };
    const email = 'nina.neu@firma.de';
    const created = await admin.post('/api/admin/users').send(data).expect(201);
    const { id, ...rest } = created.body.user;
    assert.deepEqual(rest, { ...data, email, active: true, lastLogin: null });
    assert.equal((await lastAudit()).details, 'Nina Neu (IT), Rolle Nutzer');
    await signIn(email, created.body.initialPassword);
    await expectError(admin.post('/api/admin/users').send(data), 409, 'EMAIL_TAKEN');
    await expectError(admin.put(`/api/admin/users/${id}`).send({ ...data, email: USER }), 409, 'EMAIL_TAKEN');
    await expectError(admin.post('/api/admin/users').send({ ...data, email: 'x@y.de', department: 'Raumfahrt' }), 400, 'INVALID_INPUT');
    await expectError(admin.put('/api/admin/users/99999').send(data), 404, 'USER_NOT_FOUND');

    const self = { firstName: 'Felix', lastName: 'Brandt', email: ADMIN, department: 'IT', role: 'admin' };
    await expectError(admin.put('/api/admin/users/6/active').send({ active: false }), 409, 'SELF_CHANGE');
    await expectError(admin.put('/api/admin/users/6').send({ ...self, role: 'nutzer' }), 409, 'SELF_CHANGE');
    await admin.put('/api/admin/users/6').send(self).expect(200);
    await database.execute('DELETE FROM users WHERE user_id = ?', [id]);
  });

  test('booking lifecycle keeps its ID and every version', async () => {
    const agent = await signIn();
    const created = await agent.post('/api/bookings')
      .send(draft({ title: '  ', inviteeIds: [5], online: true, onlineInviteeIds: [6] })).expect(201);
    const { id } = created.body;
    assert.deepEqual(created.body, {
      id, roomId: 1, userId: 4, userName: 'Harald Weizmann', title: 'Besprechung',
      start: '2027-02-10T09:00:00.000Z', end: '2027-02-10T10:00:00.000Z', online: true,
      invitees: [{ id: 5, name: 'Claudia Meyer', department: 'Buchhaltung', status: 'open' }],
      onlineInvitees: [{ id: 6, name: 'Felix Brandt', department: 'IT', status: 'open' }],
    });
    // Stored as UTC, whatever the time zone of this process.
    const stored = await row('SELECT booking_id, CAST(starts_at AS CHAR) AS starts FROM bookings WHERE meeting_id = ?', [id]);
    assert.deepEqual([stored.booking_id, stored.starts], [id, '2027-02-10 09:00:00']);
    assert.equal((await lastAudit()).details, 'Raum A_01, Mi 10.02. 10:00–11:00 Uhr');

    const guest = await signIn(OTHER);
    const reply = await guest.put(`/api/invitations/${id}`).send({ status: 'accepted' }).expect(200);
    assert.equal(reply.body.status, 'accepted');
    assert.equal(reply.body.fromName, 'Harald Weizmann');

    // Same slot: replies stay. New slot: everyone is asked again.
    const renamed = await agent.put(`/api/bookings/${id}`).send(draft({ title: 'Neu', inviteeIds: [5, 11] })).expect(200);
    assert.equal(renamed.body.id, id);
    assert.deepEqual(renamed.body.invitees.map((p) => [p.id, p.status]), [[5, 'accepted'], [11, 'open']]);
    assert.deepEqual(renamed.body.onlineInvitees, []);
    assert.equal((await lastAudit()).details, 'Raum A_01, Mi 10.02. 10:00–11:00 Uhr: Titel, Teilnehmende, Videokonferenz geändert');
    const moved = await agent.put(`/api/bookings/${id}`)
      .send(draft({ roomId: 2, end: at('2027-02-10', '12:00'), inviteeIds: [5, 11] })).expect(200);
    assert.deepEqual([moved.body.roomId, moved.body.invitees[0].status], [2, 'open']);
    assert.equal((await lastAudit()).details, 'Raum A_01, Mi 10.02. 10:00–11:00 Uhr → Raum A_02, Mi 10.02. 10:00–12:00 Uhr');

    const list = () => agent.get('/api/bookings').query({ from: at('2027-02-10', '11:30'), to: at('2027-02-11', '00:00') }).expect(200);
    assert.deepEqual((await list()).body, [moved.body]);
    await agent.delete(`/api/bookings/${id}`).expect(204);
    assert.deepEqual((await list()).body, []);
    assert.deepEqual((await guest.get('/api/invitations').expect(200)).body, []);
    await expectError(agent.delete(`/api/bookings/${id}`), 404, 'BOOKING_NOT_FOUND');
    const versions = await database.execute('SELECT status, is_active FROM bookings WHERE meeting_id = ? ORDER BY booking_id', [id]);
    assert.deepEqual(versions.map((v) => [v.status, v.is_active]),
      [['geplant', 0], ['geplant', 0], ['geplant', 0], ['abgesagt', 1]]);
  });

  test('overlaps are refused, adjacent bookings are fine', async () => {
    const agent = await signIn();
    const other = await signIn(OTHER);
    await agent.post('/api/bookings').send(draft()).expect(201);
    const overlap = draft({ start: at('2027-02-10', '10:30'), end: at('2027-02-10', '11:30') });
    const error = await expectError(other.post('/api/bookings').send(overlap), 409, 'ROOM_CONFLICT');
    assert.deepEqual(error.conflict, { title: 'Test', start: draft().start, end: draft().end, userName: 'Harald Weizmann' });
    const next = await other.post('/api/bookings')
      .send(draft({ start: at('2027-02-10', '11:00'), end: at('2027-02-10', '12:00') })).expect(201);
    await other.post('/api/bookings').send(draft({ start: at('2027-02-10', '09:00'), end: at('2027-02-10', '10:00') })).expect(201);
    await other.post('/api/bookings').send(draft({ roomId: 2 })).expect(201);
    await expectError(other.put(`/api/bookings/${next.body.id}`).send(overlap), 409, 'ROOM_CONFLICT');
    // A refused change leaves the booking as it was.
    const { body } = await other.get('/api/bookings').query({ from: next.body.start, to: next.body.end }).expect(200);
    assert.deepEqual(body, [next.body]);
  });

  test('parallel requests for one slot: exactly one wins', async () => {
    const agents = [await signIn(), await signIn(OTHER), await signIn(ADMIN)];
    const results = await Promise.all(Array.from({ length: 24 }, (_, i) => agents[i % 3].post('/api/bookings')
      .send(draft({ start: at('2027-02-10', i % 2 ? '10:00' : '10:30'), end: at('2027-02-10', '11:30'), inviteeIds: [11, 12] }))));
    const statuses = results.map((result) => result.status);
    assert.equal(statuses.filter((status) => status === 201).length, 1, statuses.join());
    assert.equal(statuses.filter((status) => status === 409).length, 23, statuses.join());
  });

  test('parallel swaps between two rooms neither overlap nor fail with 500', async () => {
    const agent = await signIn();
    const a = (await agent.post('/api/bookings').send(draft({ roomId: 1, inviteeIds: [11] })).expect(201)).body;
    const b = (await agent.post('/api/bookings').send(draft({ roomId: 2, inviteeIds: [11] })).expect(201)).body;
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => agent.put(`/api/bookings/${i % 2 ? a.id : b.id}`)
      .send(draft({ roomId: 1 + (i % 4 === 1 || i % 4 === 2 ? 1 : 2), inviteeIds: [i % 3 ? 11 : 12] }))));
    assert.ok(results.every((result) => [200, 409, 503].includes(result.status)), results.map((r) => r.status).join());
    const overlaps = await row(`SELECT COUNT(*) AS n FROM bookings x JOIN bookings y ON y.room_id = x.room_id
      AND y.booking_id > x.booking_id AND y.starts_at < x.ends_at AND y.ends_at > x.starts_at
      WHERE x.is_active = 1 AND y.is_active = 1 AND x.status = 'geplant' AND y.status = 'geplant'`);
    assert.equal(overlaps.n, 0);
    const current = await row('SELECT COUNT(*) AS n FROM bookings WHERE is_active = 1');
    assert.equal(current.n, 2);
  });

  test('past, opening hours and weekend, also after the clock change', async () => {
    const agent = await signIn();
    const post = (day, from, to) => agent.post('/api/bookings').send(draft({ start: at(day, from), end: at(day, to) }));
    await expectError(post('2027-02-05', '10:00', '11:00'), 400, 'IN_PAST');
    await expectError(post('2027-02-08', '07:30', '09:00'), 400, 'IN_PAST');
    await expectError(post('2027-02-10', '06:30', '08:00'), 400, 'OUTSIDE_HOURS');
    await expectError(post('2027-02-10', '18:30', '19:30'), 400, 'OUTSIDE_HOURS');
    await expectError(post('2027-02-13', '10:00', '11:00'), 400, 'OUTSIDE_HOURS');
    await expectError(agent.post('/api/bookings').send(draft({ end: at('2027-02-11', '11:00') })), 400, 'OUTSIDE_HOURS');
    const winter = await post('2027-03-26', '07:00', '19:00').expect(201);
    const summer = await post('2027-03-29', '07:00', '19:00').expect(201);
    assert.deepEqual([winter.body.start, summer.body.start], ['2027-03-26T06:00:00.000Z', '2027-03-29T05:00:00.000Z']);
  });

  test('a running booking can be extended, a finished one is closed', async () => {
    const agent = await signIn();
    const input = draft({ start: at('2027-02-08', '09:00'), end: at('2027-02-08', '10:00'), inviteeIds: [5] });
    const { id } = (await agent.post('/api/bookings').send(input).expect(201)).body;
    now = localDate('2027-02-08', '09:30');
    const extended = { ...input, end: at('2027-02-08', '11:00') };
    await agent.put(`/api/bookings/${id}`).send(extended).expect(200);
    await expectError(agent.put(`/api/bookings/${id}`).send({ ...extended, start: at('2027-02-08', '09:10') }), 400, 'IN_PAST');
    now = localDate('2027-02-08', '11:00');
    await expectError(agent.put(`/api/bookings/${id}`).send(extended), 409, 'BOOKING_PAST');
    await expectError(agent.delete(`/api/bookings/${id}`), 409, 'BOOKING_PAST');
    const guest = await signIn(OTHER);
    await expectError(guest.put(`/api/invitations/${id}`).send({ status: 'declined' }), 409, 'BOOKING_PAST');
    assert.equal((await guest.get('/api/invitations')).body.length, 1);
    now = localDate('2027-03-11', '11:00');
    assert.equal((await guest.get('/api/invitations')).body.length, 0);
  });

  test('capacity counts the organiser but not people online', async () => {
    const agent = await signIn();
    const full = draft({ roomId: 6, inviteeIds: [1, 2, 3], online: true, onlineInviteeIds: [5, 6] }); // B_03 has 4 seats
    await expectError(agent.post('/api/bookings').send({ ...full, inviteeIds: [1, 2, 3, 8] }), 400, 'ROOM_FULL');
    await agent.post('/api/bookings').send(full).expect(201);
  });

  test('a lowered room capacity keeps existing bookings editable', async () => {
    const agent = await signIn();
    const booking = draft({ roomId: 1, inviteeIds: [1, 2] });
    const { id } = (await agent.post('/api/bookings').send(booking).expect(201)).body;
    await database.execute('UPDATE rooms SET capacity = 1 WHERE room_id = 1');
    await agent.put(`/api/bookings/${id}`).send({ ...booking, title: 'Neuer Titel' }).expect(200);
    await expectError(agent.put(`/api/bookings/${id}`).send({ ...booking, inviteeIds: [1, 2, 3] }), 400, 'ROOM_FULL');
    await agent.put(`/api/bookings/${id}`).send({ ...booking, inviteeIds: [1] }).expect(200);
  });

  test('online invitees are ignored without a video conference', async () => {
    const agent = await signIn();
    const created = await agent.post('/api/bookings')
      .send(draft({ inviteeIds: [1], online: false, onlineInviteeIds: [1, 2] })).expect(201);
    assert.deepEqual(created.body.invitees.map((person) => person.id), [1]);
    assert.deepEqual(created.body.onlineInvitees, []);
  });

  test('invalid booking input is rejected', async () => {
    const agent = await signIn();
    const invalid = [
      { start: 'morgen' }, { start: draft().end, end: draft().start }, { title: 'x'.repeat(201) }, { roomId: '1' },
      { inviteeIds: [4] }, { inviteeIds: [7] }, { inviteeIds: [99999] }, { inviteeIds: 'alle' }, { online: 'ja' },
      { inviteeIds: [5], online: true, onlineInviteeIds: [5] }, { start: '2027-02-10T09:00:30.000Z' },
    ];
    for (const changes of invalid) await expectError(agent.post('/api/bookings').send(draft(changes)), 400, 'INVALID_INPUT');
    await expectError(agent.post('/api/bookings').send([]), 400, 'INVALID_INPUT');
    await expectError(agent.post('/api/bookings').send(draft({ roomId: 8 })), 404, 'ROOM_NOT_FOUND');
    for (const query of [{}, { from: draft().start }, { from: draft().end, to: draft().start }, { from: '2020-01-01T00:00:00Z', to: draft().start }]) {
      await expectError(agent.get('/api/bookings').query(query), 400, 'INVALID_INPUT');
    }
    assert.equal((await row('SELECT COUNT(*) AS n FROM bookings')).n, 0);
  });

  test('only the organiser or an admin may change a booking', async () => {
    const agent = await signIn();
    const { id } = (await agent.post('/api/bookings').send(draft()).expect(201)).body;
    const other = await signIn(OTHER);
    await expectError(other.put(`/api/bookings/${id}`).send(draft()), 403, 'FORBIDDEN');
    await expectError(other.delete(`/api/bookings/${id}`), 403, 'FORBIDDEN');
    const admin = await signIn(ADMIN);
    const changed = await admin.put(`/api/bookings/${id}`).send(draft({ title: 'Admin' })).expect(200);
    assert.deepEqual([changed.body.userName, changed.body.title], ['Harald Weizmann', 'Admin']);
    await admin.delete(`/api/bookings/${id}`).expect(204);
    assert.equal((await lastAudit()).details, 'Raum A_01, Mi 10.02. 10:00–11:00 Uhr (Buchung von Harald Weizmann)');
  });

  test('invitations: reply, change of mind, strangers', async () => {
    const agent = await signIn();
    const { id } = (await agent.post('/api/bookings').send(draft({ inviteeIds: [5] })).expect(201)).body;
    const guest = await signIn(OTHER);
    const [invitation] = (await guest.get('/api/invitations').expect(200)).body;
    assert.deepEqual(Object.keys(invitation), ['id', 'fromName', 'title', 'roomId', 'start', 'end', 'createdAt', 'status']);
    assert.ok(Math.abs(Date.parse(invitation.createdAt) - Date.now()) < 10_000);
    for (const status of ['accepted', 'declined', 'declined']) {
      const reply = await guest.put(`/api/invitations/${id}`).send({ status }).expect(200);
      assert.deepEqual(reply.body, { ...invitation, status });
    }
    const rows = await database.execute('SELECT status, is_active FROM booking_participants WHERE meeting_id = ? ORDER BY booking_participant_id', [id]);
    assert.deepEqual(rows.map((r) => [r.status, r.is_active]), [['eingeladen', 0], ['angenommen', 0], ['abgelehnt', 1]]);
    await expectError(guest.put(`/api/invitations/${id}`).send({ status: 'open' }), 400, 'INVALID_INPUT');
    await expectError(agent.put(`/api/invitations/${id}`).send({ status: 'accepted' }), 404, 'INVITATION_NOT_FOUND');
  });

  test('people lists active colleagues without oneself', async () => {
    const agent = await signIn();
    const { body } = await agent.get('/api/people').expect(200);
    assert.ok(body.some((person) => person.name === 'Felix Brandt' && person.department === 'IT'));
    assert.ok(!body.some((person) => ['Harald Weizmann', 'Jonas Pfeiffer'].includes(person.name)));
  });

  test('room administration: create, rename, equipment, deletion', async () => {
    const admin = await signIn(ADMIN);
    const options = (await admin.get('/api/admin/options').expect(200)).body;
    assert.ok(options.departments.includes('IT') && options.equipment.includes('Beamer') && options.floors.includes('EG'));
    assert.ok(!options.equipment.includes('Overheadprojektor'));
    const data = { name: 'D_01', capacity: 5, floor: 'EG', equipment: ['Beamer', 'Kamera'] };
    const created = (await admin.post('/api/admin/rooms').send(data).expect(201)).body;
    assert.deepEqual(created, { id: created.id, ...data });
    await expectError(admin.post('/api/admin/rooms').send({ ...data, name: 'd_01' }), 409, 'NAME_TAKEN');
    await expectError(admin.put(`/api/admin/rooms/${created.id}`).send({ ...data, name: 'A_01' }), 409, 'NAME_TAKEN');
    await expectError(admin.post('/api/admin/rooms').send({ ...data, name: 'D_02', equipment: ['Sauna'] }), 400, 'INVALID_INPUT');
    for (const equipment of [['Telefon'], ['Beamer', 'Telefon'], []]) {
      const updated = await admin.put(`/api/admin/rooms/${created.id}`).send({ ...data, equipment }).expect(200);
      assert.deepEqual(updated.body.equipment, equipment);
    }

    const booking = (await admin.post('/api/bookings').send(draft({ roomId: created.id })).expect(201)).body;
    const error = await expectError(admin.delete(`/api/admin/rooms/${created.id}`), 409, 'ROOM_HAS_BOOKINGS');
    assert.equal(error.count, 1);
    await admin.delete(`/api/bookings/${booking.id}`).expect(204);
    await admin.delete(`/api/admin/rooms/${created.id}`).expect(204);
    assert.equal((await lastAudit()).details, 'D_01 (EG)');
    await expectError(admin.get(`/api/rooms/${created.id}`), 404, 'ROOM_NOT_FOUND');
    const revived = await admin.post('/api/admin/rooms').send({ ...data, capacity: 9 }).expect(201);
    assert.deepEqual(revived.body, { id: created.id, ...data, capacity: 9 });
    await database.execute('DELETE FROM rooms WHERE room_id = ?', [created.id]);
  });

  test('deleting a room and booking it at the same time never leaves an orphan', async () => {
    const admin = await signIn(ADMIN);
    const room = (await admin.post('/api/admin/rooms').send({ name: 'E_01', capacity: 5, floor: 'EG', equipment: [] }).expect(201)).body;
    const results = await Promise.all([
      admin.post('/api/bookings').send(draft({ roomId: room.id })), admin.delete(`/api/admin/rooms/${room.id}`),
    ]);
    assert.ok([[201, 409], [404, 204]].some((expected) => String(expected) === String(results.map((r) => r.status))));
    await database.execute('DELETE FROM rooms WHERE room_id = ?', [room.id]);
  });

  test('audit log is newest first and refuses foreign origins for writes', async () => {
    const admin = await signIn(ADMIN);
    await admin.post('/api/bookings').set('Origin', 'https://evil.example').send(draft()).expect(403);
    await admin.post('/api/bookings').send(draft()).expect(201);
    const { body } = await admin.get('/api/admin/audit').expect(200);
    assert.deepEqual(body.map((entry) => entry.action), ['booking_created', 'login']);
    assert.deepEqual(Object.keys(body[0]), ['id', 'at', 'userName', 'action', 'details']);
  });

  test('demo reset fills the application with usable data', async () => {
    now = new Date();
    await resetDemo(database, now);
    const felix = await signIn(ADMIN);
    const harald = await signIn();
    for (const agent of [felix, harald]) {
      const invitations = (await agent.get('/api/invitations').expect(200)).body;
      assert.ok(invitations.some((entry) => entry.status === 'open' && Date.parse(entry.start) > now));
      assert.ok(invitations.some((entry) => entry.status === 'accepted'));
    }
    const day = 86_400_000;
    const { body } = await felix.get('/api/bookings')
      .query({ from: new Date(now - 14 * day).toISOString(), to: new Date(+now + 21 * day).toISOString() }).expect(200);
    for (const id of [4, 6]) assert.ok(body.some((booking) => booking.userId === id && Date.parse(booking.start) > now));
    assert.ok(body.some((booking) => booking.onlineInvitees.length > 0));
    assert.ok((await felix.get('/api/admin/audit').expect(200)).body.length > 50);
    await expectError(request(app).post('/api/auth/login').send({ email: 'jonas.pfeiffer@firma.de', password: 'demo' }), 403, 'ACCOUNT_DISABLED');
  });

  test('database errors never reach the client', async () => {
    const agent = await signIn();
    const broken = createApp({
      database: {
        execute: database.execute,
        transaction: (work) => database.transaction((tx) => work({ execute: () => tx.execute('SELECT * FROM missing_table') })),
      },
      env, clock: () => now, logger: { error(error) { errors.push(error); } },
    });
    const cookie = (await agent.post('/api/auth/login').send({ email: USER, password: 'demo' })).headers['set-cookie'];
    const error = await expectError(request(broken).post('/api/bookings').set('Cookie', cookie).send(draft()), 503, 'DATABASE_UNAVAILABLE');
    assert.doesNotMatch(JSON.stringify(error), /missing_table/);
    assert.equal(errors.length, 1);
  });
});
