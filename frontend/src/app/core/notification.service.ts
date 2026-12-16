import { Injectable, computed, inject, signal } from '@angular/core';

import { ApiService } from './api.service';
import { Clock } from './clock.service';
import { DataService, reconcile } from './data.service';
import { Invitation, InvitationStatus } from './models';
import { Session } from './session';

/** Invitations addressed to the signed-in person. */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly api = inject(ApiService);
  private readonly session = inject(Session);
  private readonly clock = inject(Clock);
  private readonly data = inject(DataService);
  private readonly _invitations = signal<Invitation[]>([]);
  /** Counts own replies; a refresh started before one must not undo it on screen. */
  private replies = 0;

  readonly invitations = this._invitations.asReadonly();
  /** Waiting for a reply; meetings that are over need none any more. */
  readonly open = computed(() => this._invitations().filter((i) => i.status === 'open' && i.end > this.clock.now()));
  readonly unreadCount = computed(() => this.open().length);
  readonly accepted = computed(() => this._invitations().filter((i) => i.status === 'accepted'));

  constructor() {
    this.session.onReset(() => this._invitations.set([]));
  }

  async refresh(): Promise<void> {
    const replies = this.replies;
    await this.session.apply(this.api.invitations(), (list) => {
      if (replies === this.replies) this._invitations.update((old) => reconcile(old, list));
    });
  }

  async respond(id: number, status: InvitationStatus): Promise<void> {
    try {
      await this.session.apply(this.api.respond(id, status), (updated) => {
        this.replies++;
        this._invitations.update((list) => list.map((i) => (i.id === id ? updated : i)));
      });
      // The booking lists the reply, too.
      this.data.refreshBookings().catch(() => undefined);
    } catch (e) {
      // The meeting may have been cancelled or moved in the meantime.
      this.refresh().catch(() => undefined);
      throw e;
    }
  }
}
