import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

import { toApiError } from './api-error';
import { toAdminUser, toBooking, toBookingBody, toUser } from './api.mapping';

describe('DTO mapping', () => {
  it('turns ISO strings into dates and keeps the rest', () => {
    const booking = toBooking({
      id: 7, roomId: 1, userId: 2, userName: 'Harald Weizmann', title: 'Abschluss',
      start: '2026-12-16T08:00:00.000Z', end: '2026-12-16T09:30:00.000Z',
      online: false, invitees: [{ id: 3, name: 'Tom Reuter', department: 'Personal', status: 'open' }], onlineInvitees: [],
    });
    expect(booking.start.getTime()).toBe(Date.UTC(2026, 11, 16, 8));
    expect(booking.end.getTime()).toBe(Date.UTC(2026, 11, 16, 9, 30));
    expect(booking.invitees[0].status).toBe('open');
  });

  it('maps the role to isAdmin', () => {
    const dto = { id: 1, name: 'A B', firstName: 'A', lastName: 'B', email: 'a@b.de', department: 'IT' };
    expect(toUser({ ...dto, role: 'admin' }).isAdmin).toBe(true);
    expect(toUser({ ...dto, role: 'nutzer' }).isAdmin).toBe(false);
  });

  it('keeps a missing last login as null', () => {
    const dto = { id: 1, firstName: 'A', lastName: 'B', email: 'a@b.de', department: 'IT', role: 'nutzer', active: true } as const;
    expect(toAdminUser({ ...dto, lastLogin: null }).lastLogin).toBeNull();
  });

  it('sends ids and drops online guests when the meeting is not online', () => {
    const person = (id: number) => ({ id, name: '', department: '' });
    const input = {
      roomId: 1, title: ' Daily ', online: false, invitees: [person(3)], onlineInvitees: [person(4)],
      start: new Date('2026-12-16T08:00:00Z'), end: new Date('2026-12-16T09:00:00Z'),
    };
    expect(toBookingBody(input)).toEqual({
      roomId: 1, title: 'Daily', online: false, inviteeIds: [3], onlineInviteeIds: [],
      start: '2026-12-16T08:00:00.000Z', end: '2026-12-16T09:00:00.000Z',
    });
  });
});

describe('toApiError', () => {
  it('takes over code, message and extra fields from the server', () => {
    const error = toApiError(
      new HttpErrorResponse({
        status: 401,
        error: { error: { code: 'INVALID_CREDENTIALS', message: 'Falsch.', remainingAttempts: 2 } },
      }),
    );
    expect(error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Falsch.', status: 401, offline: false });
    expect(error.extra).toEqual({ remainingAttempts: 2 });
  });

  it('explains an unreachable server, also behind a proxy', () => {
    for (const response of [new HttpErrorResponse({ status: 0 }), new HttpErrorResponse({ status: 502, error: '<html>' })]) {
      expect(toApiError(response).offline).toBe(true);
      expect(toApiError(response).message).toContain('nicht erreichbar');
    }
    expect(toApiError(new TimeoutError()).offline).toBe(true);
  });
});
