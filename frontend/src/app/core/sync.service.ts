import { Injectable, inject, signal } from '@angular/core';

import { toApiError } from './api-error';
import { AuthService } from './auth.service';
import { DataService } from './data.service';
import { NotificationService } from './notification.service';

const INTERVAL_MS = 30_000;
/** Returning to the window fires several events at once. */
const FOCUS_PAUSE_MS = 2_000;

/** Keeps the data current while the page is visible, so people see each other's bookings. */
@Injectable({ providedIn: 'root' })
export class SyncService {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notifications = inject(NotificationService);

  private timer?: ReturnType<typeof setInterval>;
  private lastFocus = 0;

  /** The last refresh got no answer; what is on screen may be out of date. */
  readonly offline = signal(false);

  start(): void {
    this.stop();
    this.timer = setInterval(() => this.poll(), INTERVAL_MS);
    window.addEventListener('focus', this.onFocus);
    document.addEventListener('visibilitychange', this.onFocus);
  }

  stop(): void {
    clearInterval(this.timer);
    window.removeEventListener('focus', this.onFocus);
    document.removeEventListener('visibilitychange', this.onFocus);
    this.offline.set(false);
  }

  private poll(): void {
    if (document.visibilityState === 'visible') void this.refresh(false);
  }

  private readonly onFocus = () => {
    if (document.visibilityState !== 'visible' || Date.now() - this.lastFocus < FOCUS_PAUSE_MS) return;
    this.lastFocus = Date.now();
    void this.auth.verify();
    void this.refresh(true);
  };

  /** Rooms and people rarely change; `all` includes them. */
  private async refresh(all: boolean): Promise<void> {
    if (!this.auth.signedIn()) return;
    try {
      await Promise.all([all ? this.data.load() : this.data.refreshBookings(), this.notifications.refresh()]);
      this.offline.set(false);
    } catch (e) {
      this.offline.set(this.auth.signedIn() && toApiError(e).offline);
    }
  }
}
