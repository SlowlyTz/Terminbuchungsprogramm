import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, input, linkedSignal, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AutoCompleteCompleteEvent, AutoCompleteModule } from '@openng/optimus-ui/autocomplete';
import { DatePickerModule } from '@openng/optimus-ui/datepicker';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';
import { ToggleSwitchModule } from '@openng/optimus-ui/toggleswitch';

import { AuthService } from '../../core/auth.service';
import { WINDOW_DAYS_AHEAD, addDays, combine, startOfDay, toTime } from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { BookingDraft, Invitee } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { seatLimit, seatLimitWarning } from '../../core/seats';
import { Collapsible } from '../collapsible/collapsible';
import { ConflictInfo } from './conflict';
import { DraftState } from './draft-state';

/** The fields of a booking, shared by the dialogs for a new booking and for editing one. */
@Component({
  selector: 'app-booking-form',
  imports: [
    DatePipe,
    FormsModule,
    AutoCompleteModule,
    DatePickerModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TagModule,
    ToggleSwitchModule,
    Collapsible,
  ],
  templateUrl: './booking-form.html',
  styleUrl: './booking-form.scss',
  host: { '(keydown.enter)': 'onEnter($event)' },
})
export class BookingForm implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);

  readonly draft = model.required<BookingDraft>();
  readonly state = input.required<DraftState>();
  /** Keeps the ids apart when two dialogs exist on one page. */
  readonly prefix = input.required<string>();
  readonly organizerId = input.required<number>();
  readonly conflict = input<ConflictInfo | null>(null);
  readonly error = input<string | null>(null);

  /** Enter in one of the plain fields. */
  readonly submitted = output<void>();

  readonly rooms = this.data.rooms;
  readonly minDate = startOfDay(new Date());
  readonly maxDate = addDays(this.minDate, WINDOW_DAYS_AHEAD);
  readonly weekend = [0, 6];

  readonly suggestions = signal<Invitee[]>([]);
  /** "Weitere Angaben"; opened when the seat limit is hit so the video switch is in view. */
  readonly moreOpen = signal(false);

  // The time pickers work with Date, the draft with "HH:mm". Keeping the picker's own Date while
  // the time is unchanged stops ngModel from rewriting the field while someone is typing.
  readonly startPick = linkedSignal<string, Date | null>({
    source: () => this.draft().startTime,
    computation: (time, prev) => pickFor(time, prev?.value),
  });
  readonly endPick = linkedSignal<string, Date | null>({
    source: () => this.draft().endTime,
    computation: (time, prev) => pickFor(time, prev?.value),
  });

  readonly ownBooking = computed(() => this.organizerId() === this.auth.user().id);
  readonly seatCapacity = computed(() => this.state().room()?.capacity ?? 0);
  /** Organiser plus the people invited to the room; online participants take no seat. */
  readonly seatsTaken = computed(() => this.draft().invitees.length + 1);
  readonly roomFull = computed(() => this.seatsTaken() >= this.seatCapacity());
  /** Switching the video conference off would drop the online participants, so it waits until they are removed. */
  readonly onlineLocked = computed(() => this.draft().online && this.draft().onlineInvitees.length > 0);

  ngOnInit(): void {
    this.moreOpen.set(this.draft().online);
  }

  patch(patch: Partial<BookingDraft>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  setStart(value: Date | null): void {
    this.startPick.set(value);
    this.patch({ startTime: value ? toTime(value) : '' });
  }

  setEnd(value: Date | null): void {
    this.endPick.set(value);
    this.patch({ endTime: value ? toTime(value) : '' });
  }

  /** Accepts the people for the room up to its seats; anything beyond is dropped with a warning. */
  setInvitees(list: Invitee[]): void {
    const d = this.draft();
    const max = seatLimit(this.seatCapacity());
    // Taking people off the list stays possible after a switch to a smaller room.
    if (list.length > max && list.length > d.invitees.length) {
      const { summary, detail } = seatLimitWarning(this.seatCapacity(), d.online);
      this.notify.warn(detail, summary);
      this.moreOpen.set(true);
      // A fresh array makes the autocomplete drop the chip it already added.
      this.patch({ invitees: [...d.invitees] });
      return;
    }
    this.patch({ invitees: list });
  }

  setOnline(online: boolean): void {
    if (!online && this.onlineLocked()) return;
    this.patch({ online });
  }

  searchInvitees(event: AutoCompleteCompleteEvent): void {
    const q = event.query.trim().toLowerCase();
    // Nobody can be in the room and online at once, so both lists are excluded.
    const d = this.draft();
    const taken = new Set([...d.invitees, ...d.onlineInvitees].map((i) => i.id).concat(this.organizerId()));
    this.suggestions.set(
      this.invitable()
        .filter((i) => !taken.has(i.id))
        .filter((i) => !q || `${i.name} ${i.department}`.toLowerCase().includes(q))
        .slice(0, 50),
    );
  }

  /** The list from the server leaves out the signed-in person, who can be invited to someone else's booking. */
  private invitable(): Invitee[] {
    if (this.ownBooking()) return this.data.people();
    const { id, name, department } = this.auth.user();
    return [...this.data.people(), { id, name, department }];
  }

  /** Enter books from any text field, except where it already picks an entry from an open list. */
  onEnter(event: Event): void {
    const target = event.target;
    if (event.defaultPrevented || (event as KeyboardEvent).repeat || !(target instanceof HTMLInputElement)) return;
    if (target.type === 'checkbox' || target.getAttribute('aria-expanded') === 'true') return;
    if (target.closest('p-autocomplete') && target.value) return;
    event.preventDefault();
    this.submitted.emit();
  }
}

/** Keeps the previous picker value while it still shows the same time. */
function pickFor(time: string, prev: Date | null | undefined): Date | null {
  if (!time) return null;
  if (prev && toTime(prev) === time) return prev;
  return combine(new Date(), time);
}
