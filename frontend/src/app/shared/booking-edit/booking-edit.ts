import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { MessageModule } from '@openng/optimus-ui/message';

import { Action } from '../../core/action';
import { startOfDay, summaryLine, toTime } from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { Booking, BookingDraft, Invitee } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { BookingFooter } from '../booking-form/booking-footer';
import { BookingForm } from '../booking-form/booking-form';
import { ConflictInfo, conflictFrom } from '../booking-form/conflict';
import { draftState } from '../booking-form/draft-state';

/** Edit dialog for an existing booking; works on a copy, so refreshes in the background do not disturb it. */
@Component({
  selector: 'app-booking-edit',
  imports: [DialogModule, MessageModule, BookingFooter, BookingForm],
  templateUrl: './booking-edit.html',
  styles: `p-message { display: block; margin-bottom: 1rem; }`,
})
export class BookingEdit {
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);

  /** The booking as it was when the dialog was opened. */
  readonly booking = input<Booking | null>(null);

  readonly close = output<void>();
  readonly saved = output<Booking>();

  readonly draft = signal<BookingDraft | null>(null);
  readonly state = draftState(this.draft, this.booking);
  readonly action = new Action();
  private readonly serverConflict = signal<ConflictInfo | null>(null);
  readonly conflict = computed(() => this.serverConflict() ?? this.state.conflict());

  readonly header = computed(() => `Buchung in Raum ${this.data.roomName(this.booking()?.roomId ?? 0)} bearbeiten`);

  private readonly live = computed(() => this.data.bookingById().get(this.booking()?.id ?? 0));
  readonly gone = computed(() => this.booking() !== null && !this.live());
  /** Someone else changed the booking meanwhile; saving would silently undo that. */
  readonly changedTo = computed(() => {
    const b = this.booking();
    const live = this.live();
    return b && live && !sameBooking(b, live) ? `„${live.title}“, ${summaryLine(this.data.roomName(live.roomId), live)}` : null;
  });

  readonly unchanged = computed(() => {
    const b = this.booking();
    const d = this.draft();
    const range = this.state.range();
    return !b || !d || (range !== null && sameBooking(b, { ...d, ...range }));
  });

  constructor() {
    // Refill the form whenever another booking is handed in.
    effect(() => {
      const b = this.booking();
      untracked(() => this.change(b ? toDraft(b) : null));
    });
  }

  change(draft: BookingDraft | null): void {
    this.draft.set(draft);
    this.serverConflict.set(null);
    this.action.error.set(null);
  }

  async save(): Promise<void> {
    const b = this.booking();
    const d = this.draft();
    const range = this.state.range();
    if (!b || !d || !range || this.state.problem() || this.unchanged() || this.gone()) return;

    const result = await this.action.run(() => this.data.update(b.id, { ...d, ...range }));
    if (result.ok) {
      const { title, roomId, start, end } = result.value;
      this.notify.success(`„${title}“, ${summaryLine(this.data.roomName(roomId), { start, end })}`, 'Buchung gespeichert');
      this.saved.emit(result.value);
      return;
    }
    if (!result.error) return;
    if (this.booking() !== b) {
      // Closed while waiting; the failure must still be seen.
      this.notify.error(result.error.message, 'Nicht gespeichert');
      return;
    }
    const conflict = conflictFrom(result.error);
    if (conflict) {
      this.serverConflict.set(conflict);
      this.action.error.set(null);
    }
  }
}

function toDraft(b: Booking): BookingDraft {
  return {
    roomId: b.roomId,
    date: startOfDay(b.start),
    startTime: toTime(b.start),
    endTime: toTime(b.end),
    title: b.title,
    invitees: [...b.invitees],
    online: b.online,
    onlineInvitees: [...b.onlineInvitees],
  };
}

type Content = Pick<Booking, 'roomId' | 'title' | 'start' | 'end' | 'invitees' | 'online' | 'onlineInvitees'>;

/** Same content; replies of the invited people do not count as a change. */
function sameBooking(a: Content, b: Content): boolean {
  return (
    a.roomId === b.roomId &&
    a.title === b.title &&
    a.online === b.online &&
    a.start.getTime() === b.start.getTime() &&
    a.end.getTime() === b.end.getTime() &&
    sameIds(a.invitees, b.invitees) &&
    sameIds(a.onlineInvitees, b.onlineInvitees)
  );
}

function sameIds(a: Invitee[], b: Invitee[]): boolean {
  return a.length === b.length && a.every((i) => b.some((o) => o.id === i.id));
}
