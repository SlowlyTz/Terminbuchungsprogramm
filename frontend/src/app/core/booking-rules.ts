import { Booking, BookingDraft, Room } from './models';

/** Bookable hours, Monday to Friday; the server enforces the same ones. */
export const DAY_START = 7;
export const DAY_END = 19;
/** Bookings are loaded this far ahead, so the date fields end there, too. */
export const WINDOW_DAYS_AHEAD = 365;

const MINUTE = 60_000;
const QUARTER = 15 * MINUTE;

export interface TimeRange {
  start: Date;
  end: Date;
}

// --- Dates -------------------------------------------------------------------

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

export function isWeekend(d: Date): boolean {
  return d.getDay() === 0 || d.getDay() === 6;
}

/** Midnight of the given day, or of the Monday after it on a weekend. */
export function nextWeekday(d: Date): Date {
  let r = startOfDay(d);
  while (isWeekend(r)) r = addDays(r, 1);
  return r;
}

/** Monday of the week; a weekend already counts as the following one, as nothing can be booked in between. */
export function startOfWeek(d: Date): Date {
  const r = nextWeekday(d);
  return addDays(r, 1 - r.getDay());
}

/** "HH:mm" */
export function toTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function combine(date: Date, time: string): Date {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(date);
  d.setHours(h, m, 0, 0);
  return d;
}

/** "Do 12.11." */
export function shortDate(d: Date): string {
  const day = d.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
  return `${day} ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`;
}

/** "Raum A_01, Di 12.03., 09:00–11:00 Uhr" */
export function summaryLine(roomName: string, { start, end }: TimeRange): string {
  return `Raum ${roomName}, ${shortDate(start)}, ${toTime(start)}–${toTime(end)} Uhr`;
}

// --- Checking a draft ----------------------------------------------------------

/** Start and end of the draft, or null while a field is empty. */
export function draftRange(d: Pick<BookingDraft, 'date' | 'startTime' | 'endTime'> | null): TimeRange | null {
  if (!d?.date || !d.startTime || !d.endTime) return null;
  return { start: combine(d.date, d.startTime), end: combine(d.date, d.endTime) };
}

/**
 * What keeps the draft from being booked, as a sentence for the form; null when all is well.
 * `original` is the booking being edited: a running one may keep its start in the past.
 */
export function bookingProblem(d: BookingDraft, room: Room | undefined, now: Date, original?: Booking): string | null {
  if (!room) return 'Bitte wählen Sie einen Raum.';
  if (!d.date || isWeekend(d.date)) return 'Bitte geben Sie ein Datum von Montag bis Freitag an (TT.MM.JJJJ).';
  if (!d.startTime) return 'Bitte geben Sie eine Startzeit ein, z. B. 09:00.';
  if (!d.endTime) return 'Bitte geben Sie eine Endzeit ein, z. B. 10:00.';

  const { start, end } = draftRange(d)!;
  if (end <= start) return 'Die Endzeit muss nach der Startzeit liegen.';
  if (start < combine(d.date, `${DAY_START}:00`) || end > combine(d.date, `${DAY_END}:00`)) {
    return `Räume können nur von ${hour(DAY_START)} bis ${hour(DAY_END)} Uhr gebucht werden.`;
  }
  const startUnchanged = original?.start.getTime() === start.getTime();
  // The running minute still counts, as on the server.
  if (start.getTime() + MINUTE <= now.getTime() && !startUnchanged) {
    return startOfDay(start) < startOfDay(now)
      ? 'Dieser Tag ist schon vorbei.'
      : `Die Startzeit ist schon vorbei, es ist ${toTime(now)} Uhr.`;
  }
  if (end <= now) return `Die Endzeit ist schon vorbei, es ist ${toTime(now)} Uhr.`;

  const people = d.invitees.length + 1;
  if (people > room.capacity) {
    return `Raum ${room.name} hat nur ${room.capacity} Plätze, es sind ${people} Personen vor Ort.`;
  }
  return null;
}

function hour(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

// --- Proposals -----------------------------------------------------------------

type Taken = (start: Date, end: Date) => boolean;

/** The next quarter of an hour; what a click into the running half hour proposes. */
export function earliestStart(now: Date): Date {
  return new Date(Math.ceil((now.getTime() + MINUTE) / QUARTER) * QUARTER);
}

/** First free hour on a half-hour boundary from now or the shown week, up to four weeks on. */
export function nextFreeSlot(shownWeek: Date, now: Date, taken: Taken): TimeRange | null {
  const from = shownWeek > now ? shownWeek : startOfDay(now);
  for (let i = 0; i < 28; i++) {
    const day = addDays(from, i);
    if (isWeekend(day)) continue;
    for (let m = DAY_START * 60; m + 60 <= DAY_END * 60; m += 30) {
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, m);
      const end = new Date(start.getTime() + 60 * MINUTE);
      if (start >= now && !taken(start, end)) return { start, end };
    }
  }
  return null;
}

/** The template's time on the next weekday it is neither past nor taken (looks eight weeks ahead). */
export function nextRepeat(template: TimeRange, now: Date, taken: Taken): TimeRange {
  const at = (day: Date): TimeRange => ({
    start: combine(day, toTime(template.start)),
    end: combine(day, toTime(template.end)),
  });
  let firstPossible: TimeRange | null = null;
  for (let i = 0; i < 56; i++) {
    const day = addDays(startOfDay(now), i);
    if (isWeekend(day)) continue;
    const range = at(day);
    if (range.start < now) continue;
    if (!taken(range.start, range.end)) return range;
    firstPossible ??= range;
  }
  return firstPossible!;
}
