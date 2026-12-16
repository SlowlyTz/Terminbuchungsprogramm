import { Injectable, computed, inject, signal } from '@angular/core';

import { BookingInput } from './api.mapping';
import { ApiService, RoomInput } from './api.service';
import { WINDOW_DAYS_AHEAD, addDays, startOfDay } from './booking-rules';
import { Booking, Invitee, Room } from './models';
import { Session } from './session';

/** How far back bookings are loaded. */
const WINDOW_DAYS_BACK = 60;

/** Rooms, people and bookings as signals; changes go to the server first. */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly api = inject(ApiService);
  private readonly session = inject(Session);

  private readonly _bookings = signal<Booking[]>([]);
  private readonly _rooms = signal<Room[]>([]);
  private readonly _people = signal<Invitee[]>([]);

  /** Counts own changes: a refresh that started before one would bring back the old state. */
  private changes = 0;
  private latestRefresh = 0;

  readonly rooms = this._rooms.asReadonly();
  readonly bookings = this._bookings.asReadonly();
  /** Everyone who can be invited, without the signed-in person. */
  readonly people = this._people.asReadonly();

  readonly roomById = computed(() => new Map(this.rooms().map((r) => [r.id, r])));
  readonly bookingById = computed(() => new Map(this.bookings().map((b) => [b.id, b])));

  constructor() {
    this.session.onReset(() => {
      this._bookings.set([]);
      this._rooms.set([]);
      this._people.set([]);
    });
  }

  // --- Loading -----------------------------------------------------------------

  async load(): Promise<void> {
    await Promise.all([this.refreshRooms(), this.refreshPeople(), this.refreshBookings()]);
  }

  async refreshBookings(): Promise<void> {
    const changes = this.changes;
    const refresh = ++this.latestRefresh;
    const today = startOfDay(new Date());
    const request = this.api.bookings(addDays(today, -WINDOW_DAYS_BACK), addDays(today, WINDOW_DAYS_AHEAD + 1));
    await this.session.apply(request, (list) => {
      if (changes !== this.changes || refresh !== this.latestRefresh) return;
      this._bookings.update((old) => reconcile(old, list));
    });
  }

  async refreshRooms(): Promise<void> {
    const changes = this.changes;
    await this.session.apply(this.api.rooms(), (list) => {
      if (changes === this.changes) this._rooms.update((old) => reconcile(old, list));
    });
  }

  async refreshPeople(): Promise<void> {
    await this.session.apply(this.api.people(), (list) => {
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'de'));
      this._people.update((old) => reconcile(old, sorted));
    });
  }

  // --- Bookings ----------------------------------------------------------------

  /** Upcoming ones first, the next one on top; then past ones, the latest on top. */
  bookingsForUser(userId: number, now: Date): Booking[] {
    const own = this._bookings().filter((b) => b.userId === userId);
    return [
      ...own.filter((b) => b.end > now).sort(byStart),
      ...own.filter((b) => b.end <= now).sort((a, b) => byStart(b, a)),
    ];
  }

  upcomingForUser(userId: number, now: Date): Booking[] {
    return this.bookingsForUser(userId, now).filter((b) => b.end > now);
  }

  /** The latest booking whose room still exists, as a template for a new one. */
  lastBookingOfUser(userId: number): Booking | undefined {
    const rooms = this.roomById();
    return this._bookings()
      .filter((b) => b.userId === userId && rooms.has(b.roomId))
      .sort(byStart)
      .at(-1);
  }

  /**
   * Returns the booking that overlaps the requested range, if any.
   * `ignoreId` skips one booking, so editing it does not collide with itself.
   */
  findConflict(roomId: number, start: Date, end: Date, ignoreId?: number): Booking | undefined {
    return this._bookings().find((b) => b.id !== ignoreId && b.roomId === roomId && b.start < end && b.end > start);
  }

  create(input: BookingInput): Promise<Booking> {
    return this.change(this.api.createBooking(input), (created) =>
      this._bookings.update((list) => [...list.filter((b) => b.id !== created.id), created]),
    );
  }

  update(id: number, input: BookingInput): Promise<Booking> {
    return this.change(this.api.updateBooking(id, input), (updated) =>
      this._bookings.update((list) => list.map((b) => (b.id === id ? updated : b))),
    );
  }

  cancel(id: number): Promise<void> {
    return this.change(this.api.cancelBooking(id), () =>
      this._bookings.update((list) => list.filter((b) => b.id !== id)),
    );
  }

  // --- Rooms -------------------------------------------------------------------

  roomName(id: number): string {
    return this.roomById().get(id)?.name ?? 'nicht mehr vorhanden';
  }

  /** Bookings in this room that have not ended yet; they block deletion. */
  futureBookings(roomId: number, now: Date): Booking[] {
    return this._bookings().filter((b) => b.roomId === roomId && b.end > now);
  }

  createRoom(room: RoomInput): Promise<Room> {
    return this.change(this.api.createRoom(room), (created) =>
      this._rooms.update((list) => [...list, created].sort(byName)),
    );
  }

  updateRoom(id: number, room: RoomInput): Promise<Room> {
    return this.change(this.api.updateRoom(id, room), (updated) =>
      this._rooms.update((list) => list.map((r) => (r.id === id ? updated : r)).sort(byName)),
    );
  }

  deleteRoom(id: number): Promise<void> {
    return this.change(this.api.deleteRoom(id), () => this._rooms.update((list) => list.filter((r) => r.id !== id)));
  }

  /** Applies the server's answer at once; the refresh also runs after a failure, to show what got in the way. */
  private async change<T>(request: Promise<T>, apply: (value: T) => void): Promise<T> {
    try {
      return await this.session.apply(request, (value) => {
        this.changes++;
        apply(value);
      });
    } finally {
      if (this.session.user()) this.refreshBookings().catch(() => undefined);
    }
  }
}

function byStart(a: Booking, b: Booking): number {
  return a.start.getTime() - b.start.getTime();
}

function byName(a: Room, b: Room): number {
  return a.name.localeCompare(b.name, 'de');
}

/** Keeps unchanged objects (and the list itself), so a refresh without news renders nothing. */
export function reconcile<T extends { id: number }>(old: T[], next: T[]): T[] {
  const known = new Map(old.map((o) => [o.id, o]));
  const merged = next.map((n) => {
    const o = known.get(n.id);
    return o && JSON.stringify(o) === JSON.stringify(n) ? o : n;
  });
  return merged.length === old.length && merged.every((m, i) => m === old[i]) ? old : merged;
}
