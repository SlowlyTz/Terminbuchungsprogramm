import { Component, computed, effect, inject, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { MessageModule } from '@openng/optimus-ui/message';

import { Action } from '../../core/action';
import { AuthService } from '../../core/auth.service';
import { summaryLine } from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { Booking } from '../../core/models';
import { Notify } from '../../core/notify.service';

/** Asks before a booking is cancelled, then cancels it. */
@Component({
  selector: 'app-booking-cancel',
  imports: [ButtonModule, DialogModule, MessageModule],
  template: `
    <p-dialog
      header="Buchung stornieren?"
      [visible]="booking() !== null"
      (visibleChange)="!$event && close.emit()"
      [modal]="true"
      [dismissableMask]="true"
      [draggable]="false"
      [style]="{ width: '30rem' }"
      [breakpoints]="{ '600px': '95vw' }"
    >
      @if (booking(); as b) {
        <p>
          <strong>{{ b.title }}</strong><br />
          {{ summary() }}
          @if (b.userId !== userId()) {
            <br />Gebucht von {{ b.userName }}
          }
        </p>
        @if (invited() > 0) {
          <p>
            {{ invited() }} eingeladene {{ invited() === 1 ? 'Person sieht' : 'Personen sehen' }} den Termin danach nicht
            mehr. Eine Nachricht wird nicht verschickt, bitte sagen Sie selbst Bescheid.
          </p>
        }
        @if (action.error(); as text) {
          <p-message severity="error" role="alert">{{ text }}</p-message>
        }
      }
      <ng-template #footer>
        <p-button label="Zurück" severity="secondary" [outlined]="true" [disabled]="action.busy()" (onClick)="close.emit()" />
        <p-button label="Ja, stornieren" severity="danger" [loading]="action.busy()" (onClick)="confirm()" />
      </ng-template>
    </p-dialog>
  `,
})
export class BookingCancel {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);

  readonly booking = input<Booking | null>(null);

  readonly close = output<void>();
  readonly cancelled = output<Booking>();

  readonly action = new Action();
  readonly userId = computed(() => this.auth.user().id);
  readonly summary = computed(() => {
    const b = this.booking();
    return b ? summaryLine(this.data.roomName(b.roomId), b) : '';
  });
  /** People in the room and people joining online. */
  readonly invited = computed(() => {
    const b = this.booking();
    return b ? b.invitees.length + b.onlineInvitees.length : 0;
  });

  constructor() {
    effect(() => {
      this.booking();
      this.action.error.set(null);
    });
  }

  async confirm(): Promise<void> {
    const b = this.booking();
    if (!b) return;
    const summary = this.summary();
    const result = await this.action.run(() => this.data.cancel(b.id));
    if (!result.ok) {
      // The dialog may have been closed while waiting; the failure must still be seen.
      if (result.error && !this.booking()) this.notify.error(result.error.message, 'Nicht storniert');
      return;
    }
    this.notify.success(`„${b.title}“, ${summary}`, 'Buchung storniert');
    this.cancelled.emit(b);
    this.close.emit();
  }
}
