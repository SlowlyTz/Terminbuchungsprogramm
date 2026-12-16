import { Injectable, computed, inject } from '@angular/core';
import { Router } from '@angular/router';

import { toApiError } from './api-error';
import { ApiService } from './api.service';
import { User } from './models';
import { Notify } from './notify.service';
import { safeReturnUrl } from './return-url';
import { Session } from './session';

export type AuthState = 'signed-in' | 'signed-out' | 'unreachable';

const SIGNED_OUT: User = { id: 0, name: '', firstName: '', department: '', isAdmin: false };

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly notify = inject(Notify);
  private pending: Promise<AuthState> | null = null;

  readonly user = computed(() => this.session.user() ?? SIGNED_OUT);
  readonly signedIn = computed(() => this.session.user() !== null);
  readonly isAdmin = computed(() => this.user().isAdmin);
  readonly roleText = computed(() =>
    [this.isAdmin() ? 'Administrator' : 'Mitarbeitende:r', this.user().department].filter(Boolean).join(', '),
  );
  readonly initials = computed(() =>
    this.user()
      .name.split(' ')
      .map((p) => p[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase(),
  );

  /** Asks the server for the session unless someone is known to be signed in; used by the guards. */
  resolve(): Promise<AuthState> {
    if (this.signedIn()) return Promise.resolve('signed-in');
    this.pending ??= this.load().finally(() => (this.pending = null));
    return this.pending;
  }

  private async load(): Promise<AuthState> {
    try {
      this.session.open(await this.api.me());
      return 'signed-in';
    } catch (e) {
      return toApiError(e).status === 401 ? 'signed-out' : 'unreachable';
    }
  }

  async login(email: string, password: string, remember: boolean): Promise<void> {
    this.session.open(await this.api.login(email.trim(), password, remember));
  }

  /** Throws when the server could not be told: the cookie would then still be valid. */
  async logout(): Promise<void> {
    try {
      await this.api.logout();
    } catch (e) {
      if (toApiError(e).status !== 401) throw e;
    }
    this.session.clear();
    await this.router.navigate(['/anmelden']);
  }

  /**
   * Checks whether the cookie still belongs to the person shown. It may not after signing in
   * from another tab; the page then starts over instead of mixing two people's data.
   */
  async verify(): Promise<void> {
    const shown = this.session.user();
    if (!shown) return;
    const epoch = this.session.epoch;
    try {
      const user = await this.api.me();
      if (epoch !== this.session.epoch) return;
      if (user.id !== shown.id) location.reload();
      else if (JSON.stringify(user) !== JSON.stringify(shown)) this.session.open(user);
    } catch (e) {
      if (toApiError(e).status === 401 && epoch === this.session.epoch) this.expire();
    }
  }

  /** The server no longer knows the session: back to the login page, then on to the same place. */
  expire(): void {
    const wasSignedIn = this.signedIn();
    const weiter = safeReturnUrl(this.router.url);
    this.session.clear();
    void this.router.navigate(['/anmelden'], { queryParams: weiter === '/' ? {} : { weiter } });
    if (wasSignedIn) this.notify.info('Bitte melden Sie sich erneut an.', 'Sitzung abgelaufen');
  }
}
