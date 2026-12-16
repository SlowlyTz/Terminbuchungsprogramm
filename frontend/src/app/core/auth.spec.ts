import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { MessageService } from '@openng/optimus-ui/api';

import { ApiService } from './api.service';
import { adminGuard, authGuard, guestGuard } from './auth.guard';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';
import { DataService } from './data.service';
import { safeReturnUrl } from './return-url';
import { Session } from './session';

@Component({ template: 'page' })
class Page {}

const USER = { id: 1, name: 'Felix Brandt', firstName: 'Felix', lastName: 'Brandt', email: 'f@firma.de', department: 'IT' };
const UNAUTHENTICATED = { error: { code: 'UNAUTHENTICATED', message: 'Bitte anmelden.' } };
const ROOM = { id: 1, name: 'A_01', capacity: 4, floor: 'EG', equipment: [] };
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('session handling', () => {
  let http: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'anmelden', component: Page, canActivate: [guestGuard] },
          { path: 'buchungen', component: Page, canActivate: [authGuard] },
          { path: 'verwaltung', component: Page, canActivate: [authGuard, adminGuard] },
          { path: '', component: Page },
        ]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        MessageService,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  const answerMe = (role: 'nutzer' | 'admin' | null) => {
    const request = http.expectOne('/api/auth/me');
    if (role) request.flush({ user: { ...USER, role } });
    else request.flush(UNAUTHENTICATED, { status: 401, statusText: 'Unauthorized' });
  };

  it('waits for the session before opening a deep link', async () => {
    await RouterTestingHarness.create();
    const navigation = router.navigateByUrl('/buchungen?raum=3');
    await settle();
    expect(router.url).toBe('/');
    answerMe('nutzer');
    await navigation;
    expect(router.url).toBe('/buchungen?raum=3');
  });

  it('sends signed-out visitors to the login page and remembers the target', async () => {
    const navigation = router.navigateByUrl('/buchungen?raum=3');
    await settle();
    answerMe(null);
    await settle();
    answerMe(null); // the login page asks as well
    await navigation;
    expect(router.parseUrl(router.url).queryParams).toEqual({ weiter: '/buchungen?raum=3' });
  });

  it('opens the page when the server is unreachable, so the shell can offer a retry', async () => {
    const navigation = router.navigateByUrl('/verwaltung');
    await settle();
    http.match('/api/auth/me').forEach((r) => r.error(new ProgressEvent('error')));
    await settle();
    http.match('/api/auth/me').forEach((r) => r.error(new ProgressEvent('error')));
    await navigation;
    expect(router.url).toBe('/verwaltung');
  });

  it('keeps people without admin rights out of the administration', async () => {
    const navigation = router.navigateByUrl('/verwaltung');
    await settle();
    answerMe('nutzer');
    await navigation;
    expect(router.url).toBe('/');
  });

  it('ends the session once when parallel requests answer 401, and drops all data', async () => {
    TestBed.inject(Session).open({ id: 1, name: 'Felix Brandt', firstName: 'Felix', department: 'IT', isAdmin: false });
    await router.navigateByUrl('/buchungen');
    const data = TestBed.inject(DataService);
    const loaded = data.refreshRooms();
    http.expectOne('/api/rooms').flush([ROOM]);
    await loaded;
    expect(data.rooms()).toHaveLength(1);

    const expire = vi.spyOn(TestBed.inject(AuthService), 'expire');
    const calls = Promise.allSettled([data.refreshRooms(), data.refreshPeople()]);
    for (const url of ['/api/rooms', '/api/people']) {
      http.expectOne(url).flush(UNAUTHENTICATED, { status: 401, statusText: 'Unauthorized' });
    }
    await calls;
    await settle();
    http.match('/api/auth/me').forEach((r) => r.flush(UNAUTHENTICATED, { status: 401, statusText: 'Unauthorized' }));
    await settle();
    expect(expire).toHaveBeenCalledTimes(1);
    expect(data.rooms()).toEqual([]);
    expect(router.url).toBe('/anmelden?weiter=%2Fbuchungen');
  });

  it('leaves a failed login to the login page', async () => {
    const expire = vi.spyOn(TestBed.inject(AuthService), 'expire');
    const login = TestBed.inject(ApiService).login('a@b.de', 'x', false);
    http
      .expectOne('/api/auth/login')
      .flush({ error: { code: 'INVALID_CREDENTIALS', message: 'Falsch.' } }, { status: 401, statusText: 'Unauthorized' });
    await expect(login).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(expire).not.toHaveBeenCalled();
  });

  it('drops an answer that arrives after signing out', async () => {
    const session = TestBed.inject(Session);
    const data = TestBed.inject(DataService);
    const loading = data.refreshRooms();
    session.clear();
    http.expectOne('/api/rooms').flush([ROOM]);
    await loading;
    expect(data.rooms()).toEqual([]);
  });

  it('does not let an older refresh undo a cancellation', async () => {
    const data = TestBed.inject(DataService);
    const dto = { id: 5, roomId: 1, userId: 1, userName: '', title: 'X', start: '2026-12-16T08:00:00Z', end: '2026-12-16T09:00:00Z', online: false, invitees: [], onlineInvitees: [] };
    const isList = (r: { method: string; url: string }) => r.method === 'GET' && r.url === '/api/bookings';
    const first = data.refreshBookings();
    http.expectOne(isList).flush([dto]);
    await first;

    const stale = data.refreshBookings();
    const cancelling = data.cancel(5);
    http.expectOne('/api/bookings/5').flush(null);
    await cancelling;
    http.expectOne(isList).flush([dto]);
    await stale;
    expect(data.bookings()).toEqual([]);
  });
});

describe('safeReturnUrl', () => {
  it('only accepts paths inside the app', () => {
    expect(safeReturnUrl('/kalender?raum=2')).toBe('/kalender?raum=2');
    for (const url of [undefined, '', 'kalender', 'https://evil.example', '//evil.example', '/\\evil.example', '/a\\b', '/\n/x', '/anmelden?weiter=/x']) {
      expect(safeReturnUrl(url)).toBe('/');
    }
  });
});
