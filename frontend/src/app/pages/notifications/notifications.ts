import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { TagModule } from '@openng/optimus-ui/tag';

import { toApiError } from '../../core/api-error';
import { Clock } from '../../core/clock.service';
import { DataService } from '../../core/data.service';
import { Invitation, InvitationStatus } from '../../core/models';
import { NotificationService } from '../../core/notification.service';
import { Notify } from '../../core/notify.service';
import { EmptyState } from '../../shared/empty-state/empty-state';

@Component({
  selector: 'app-notifications',
  imports: [DatePipe, ButtonModule, TagModule, EmptyState],
  templateUrl: './notifications.html',
  styleUrl: './notifications.scss',
})
export class Notifications {
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);
  readonly notifications = inject(NotificationService);

  readonly open = this.notifications.open;
  /** Answered ones and those that passed without a reply. */
  readonly earlier = computed(() => {
    const open = this.open();
    return this.notifications
      .invitations()
      .filter((i) => !open.includes(i))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  });
  private readonly now = inject(Clock).now;
  readonly isPast = (i: Invitation) => i.end <= this.now();

  /** Invitation and reply on their way to the server. */
  readonly pending = signal<{ id: number; status: InvitationStatus } | null>(null);
  readonly isPending = (i: Invitation, status: InvitationStatus) => this.pending()?.id === i.id && this.pending()?.status === status;

  readonly roomName = (id: number) => this.data.roomName(id);

  async respond(i: Invitation, status: 'accepted' | 'declined'): Promise<void> {
    if (this.pending()) return;
    this.pending.set({ id: i.id, status });
    try {
      await this.notifications.respond(i.id, status);
      if (status === 'accepted') this.notify.success(`„${i.title}“ steht jetzt in Ihren Terminen.`, 'Zugesagt');
      else this.notify.info(`${i.fromName} sieht Ihre Absage bei der Buchung.`, 'Abgesagt');
    } catch (e) {
      this.notify.error(toApiError(e).message, 'Antwort nicht gespeichert');
    } finally {
      this.pending.set(null);
    }
  }
}
