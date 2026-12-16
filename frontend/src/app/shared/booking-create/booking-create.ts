import { Component, ElementRef, Injector, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';

import { Action } from '../../core/action';
import { ApiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { summaryLine } from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { Booking, BookingDraft } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { BookingCancel } from '../booking-cancel/booking-cancel';
import { BookingFacts } from '../booking-facts/booking-facts';
import { BookingFooter } from '../booking-form/booking-footer';
import { BookingForm } from '../booking-form/booking-form';
import { ConflictInfo, conflictFrom } from '../booking-form/conflict';
import { draftState } from '../booking-form/draft-state';

/** Dialog for a new booking: one form, then a confirmation that stays until it is closed. */
@Component({
  selector: 'app-booking-create',
  imports: [ButtonModule, DialogModule, BookingCancel, BookingFacts, BookingFooter, BookingForm],
  templateUrl: './booking-create.html',
  styleUrl: './booking-create.scss',
})
export class BookingCreate {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);
  private readonly injector = inject(Injector);
  private readonly doneButton = viewChild('done', { read: ElementRef });

  /** The server has accepted the booking; the confirmation is showing. */
  readonly booked = output<Booking>();

  readonly draft = signal<BookingDraft | null>(null);
  private readonly created = signal<Booking | null>(null);
  readonly toCancel = signal<Booking | null>(null);

  readonly state = draftState(this.draft);
  readonly action = new Action();
  private readonly serverConflict = signal<ConflictInfo | null>(null);
  readonly conflict = computed(() => this.serverConflict() ?? this.state.conflict());

  readonly userId = computed(() => this.auth.user().id);
  readonly visible = computed(() => this.draft() !== null || this.created() !== null);
  readonly header = computed(() => (this.created() ? 'Raum ist gebucht' : `Neue Buchung in Raum ${this.state.room()?.name ?? ''}`));

  /** The confirmed booking, kept current in case it is changed elsewhere. */
  readonly confirmed = computed(() => {
    const b = this.created();
    return b ? (this.data.bookingById().get(b.id) ?? b) : null;
  });
  readonly confirmedLine = computed(() => {
    const b = this.confirmed();
    return b ? summaryLine(this.data.roomName(b.roomId), b) : '';
  });
  readonly invited = computed(() => {
    const b = this.confirmed();
    return b ? b.invitees.length + b.onlineInvitees.length : 0;
  });

  open(draft: BookingDraft): void {
    this.created.set(null);
    this.serverConflict.set(null);
    this.action.error.set(null);
    this.draft.set(draft);
  }

  change(draft: BookingDraft): void {
    this.draft.set(draft);
    this.serverConflict.set(null);
    this.action.error.set(null);
  }

  async book(): Promise<void> {
    const d = this.draft();
    const range = this.state.range();
    if (!d || !range || this.state.problem()) return;

    const result = await this.action.run(() => this.data.create({ ...d, ...range }));
    const stillOpen = this.draft() !== null;
    if (!result.ok) {
      if (!result.error) return;
      if (stillOpen) this.fail(result.error);
      else this.notify.error(result.error.message, 'Nicht gebucht');
      return;
    }

    const booking = result.value;
    this.booked.emit(booking);
    if (!stillOpen) {
      // Closed while waiting: the booking exists anyway, so say so.
      this.notify.success(`${summaryLine(this.data.roomName(booking.roomId), booking)}.`, 'Raum ist gebucht');
      return;
    }
    this.created.set(booking);
    this.draft.set(null);
    // Enter on "Fertig" closes, so booking works without leaving the keyboard.
    afterNextRender(() => this.doneButton()?.nativeElement.querySelector('button')?.focus(), { injector: this.injector });
  }

  private fail(error: ApiError): void {
    const conflict = conflictFrom(error);
    if (!conflict) return;
    this.serverConflict.set(conflict);
    this.action.error.set(null);
  }

  dismiss(): void {
    this.draft.set(null);
    this.created.set(null);
  }
}
