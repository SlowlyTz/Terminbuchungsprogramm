import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { toApiError } from './api-error';
import { AuthService } from './auth.service';
import { DataService } from './data.service';
import { NotificationService } from './notification.service';
import { Session } from './session';

/** First load after signing in or reloading; the shell shows a skeleton until it is done. */
@Injectable({ providedIn: 'root' })
export class BootService {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notifications = inject(NotificationService);
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  private readonly _ready = signal(false);
  private readonly _error = signal<string | null>(null);

  readonly ready = this._ready.asReadonly();
  /** Why loading failed; null while loading or when everything is there. */
  readonly error = this._error.asReadonly();

  constructor() {
    this.session.onReset(() => {
      this._ready.set(false);
      this._error.set(null);
    });
  }

  async start(): Promise<void> {
    this._ready.set(false);
    this._error.set(null);
    const epoch = this.session.epoch;
    try {
      // Without an answer the guards let the page through, so this may still be open.
      const state = await this.auth.resolve();
      if (state === 'signed-out') {
        await this.rerunGuards();
        return;
      }
      await Promise.all([this.data.load(), this.notifications.refresh()]);
      if (epoch === this.session.epoch) this._ready.set(true);
    } catch (e) {
      if (epoch === this.session.epoch) this._error.set(toApiError(e).message);
    }
  }

  /** From the error page; only now it is known who is signed in, so the guards decide again. */
  async retry(): Promise<void> {
    await this.start();
    if (this._ready()) await this.rerunGuards();
  }

  private rerunGuards(): Promise<boolean> {
    return this.router.navigateByUrl(this.router.url, { onSameUrlNavigation: 'reload' });
  }
}
