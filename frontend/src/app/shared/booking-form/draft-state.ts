import { Signal, computed, inject } from '@angular/core';

import { bookingProblem, draftRange, summaryLine } from '../../core/booking-rules';
import { Clock } from '../../core/clock.service';
import { DataService } from '../../core/data.service';
import { Booking, BookingDraft } from '../../core/models';

/** What both booking dialogs derive from their draft; follows every keystroke and every refresh. */
export function draftState(draft: Signal<BookingDraft | null>, original: () => Booking | null = () => null) {
  const data = inject(DataService);
  const clock = inject(Clock);

  const range = computed(() => draftRange(draft()));
  const room = computed(() => data.roomById().get(draft()?.roomId ?? 0));
  const problem = computed(() => {
    const d = draft();
    return d ? bookingProblem(d, room(), clock.now(), original() ?? undefined) : null;
  });
  const conflict = computed(() => {
    const r = range();
    const d = draft();
    if (!d || !r || problem()) return null;
    return data.findConflict(d.roomId, r.start, r.end, original()?.id) ?? null;
  });
  /** Rooms taken at the chosen time, marked in the room list. */
  const busyRooms = computed(() => {
    const r = range();
    if (!r || r.end <= r.start) return new Set<number>();
    const taken = data.rooms().filter((o) => data.findConflict(o.id, r.start, r.end, original()?.id));
    return new Set(taken.map((o) => o.id));
  });
  const summary = computed(() => {
    const r = range();
    const name = room()?.name;
    return r && name && !problem() ? summaryLine(name, r) : null;
  });

  return { range, room, problem, conflict, busyRooms, summary };
}

export type DraftState = ReturnType<typeof draftState>;
