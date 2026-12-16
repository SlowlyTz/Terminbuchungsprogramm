import { bookingProblem, earliestStart, nextFreeSlot, nextRepeat, startOfWeek, summaryLine } from './booking-rules';
import { Booking, BookingDraft, Room } from './models';

const ROOM: Room = { id: 1, name: 'A_01', capacity: 3, floor: 'EG', equipment: [] };
/** A Wednesday. */
const NOW = new Date(2026, 11, 16, 9, 10, 30);
const person = (id: number) => ({ id, name: `P${id}`, department: 'IT' });

function draft(patch: Partial<BookingDraft> = {}): BookingDraft {
  return {
    roomId: 1, date: new Date(2026, 11, 17), startTime: '09:00', endTime: '11:00',
    title: '', invitees: [], online: false, onlineInvitees: [], ...patch,
  };
}

describe('bookingProblem', () => {
  const problem = (patch: Partial<BookingDraft>, original?: Booking) => bookingProblem(draft(patch), ROOM, NOW, original);

  it('accepts a valid draft up to both ends of the day', () => {
    expect(problem({})).toBeNull();
    expect(problem({ startTime: '07:00', endTime: '19:00' })).toBeNull();
  });

  it('names what is missing', () => {
    expect(problem({ date: null })).toContain('Datum');
    expect(problem({ date: new Date(2026, 11, 19) })).toContain('Montag bis Freitag');
    expect(problem({ startTime: '' })).toContain('Startzeit');
    expect(problem({ endTime: '' })).toContain('Endzeit');
  });

  it('checks the order and the opening hours', () => {
    expect(problem({ endTime: '09:00' })).toContain('nach der Startzeit');
    expect(problem({ startTime: '06:45' })).toContain('07:00 bis 19:00');
    expect(problem({ endTime: '19:15' })).toContain('07:00 bis 19:00');
  });

  it('refuses the past but allows the running minute', () => {
    const today = new Date(2026, 11, 16);
    expect(problem({ date: new Date(2026, 11, 15) })).toContain('Tag ist schon vorbei');
    expect(problem({ date: today, startTime: '09:00' })).toContain('es ist 09:10 Uhr');
    expect(problem({ date: today, startTime: '09:10' })).toBeNull();
  });

  it('lets a running booking keep its start', () => {
    const original = { start: new Date(2026, 11, 16, 9, 0) } as Booking;
    const today = new Date(2026, 11, 16);
    expect(problem({ date: today, startTime: '09:00', endTime: '12:00' }, original)).toBeNull();
    expect(problem({ date: today, startTime: '08:45', endTime: '12:00' }, original)).toContain('Startzeit');
    expect(problem({ date: today, startTime: '09:00', endTime: '09:10' }, original)).toContain('Endzeit');
  });

  it('counts the organiser when checking the seats', () => {
    expect(problem({ invitees: [person(2), person(3)] })).toBeNull();
    expect(problem({ invitees: [person(2), person(3), person(4)] })).toContain('nur 3 Plätze');
  });
});

describe('proposals', () => {
  it('summarises room, day and time', () => {
    const range = { start: new Date(2024, 2, 12, 9), end: new Date(2024, 2, 12, 11) };
    expect(summaryLine('A_01', range)).toBe('Raum A_01, Di 12.03., 09:00–11:00 Uhr');
  });

  it('starts at the next quarter of an hour', () => {
    expect(earliestStart(NOW)).toEqual(new Date(2026, 11, 16, 9, 15));
  });

  it('finds the next free hour and continues in the following week', () => {
    const week = startOfWeek(NOW);
    expect(nextFreeSlot(week, NOW, () => false)?.start).toEqual(new Date(2026, 11, 16, 9, 30));
    const friday = new Date(2026, 11, 18, 18, 30);
    expect(nextFreeSlot(week, friday, () => false)?.start).toEqual(new Date(2026, 11, 21, 7, 0));
    expect(nextFreeSlot(week, NOW, () => true)).toBeNull();
  });

  it('treats a weekend as the following week', () => {
    expect(startOfWeek(new Date(2026, 11, 19))).toEqual(new Date(2026, 11, 21));
    expect(startOfWeek(new Date(2026, 11, 18))).toEqual(new Date(2026, 11, 14));
  });

  it('repeats on the next day that is neither past, taken nor on a weekend', () => {
    const at = (h: number) => ({ start: new Date(2026, 10, 2, h), end: new Date(2026, 10, 2, h + 1) });
    expect(nextRepeat(at(14), NOW, () => false).start).toEqual(new Date(2026, 11, 16, 14));
    expect(nextRepeat(at(8), NOW, () => false).start).toEqual(new Date(2026, 11, 17, 8));
    const takenUntilFriday = (s: Date) => s < new Date(2026, 11, 19);
    expect(nextRepeat(at(8), NOW, takenUntilFriday).start).toEqual(new Date(2026, 11, 21, 8));
    expect(nextRepeat(at(8), NOW, () => true).start).toEqual(new Date(2026, 11, 17, 8));
  });
});
