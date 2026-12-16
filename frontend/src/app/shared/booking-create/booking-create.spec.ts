import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MessageService } from '@openng/optimus-ui/api';
import { provideOptimus } from '@openng/optimus-ui/config';

import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { addDays, nextWeekday, summaryLine } from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { Booking, BookingDraft } from '../../core/models';
import { Session } from '../../core/session';
import { BookingCreate } from './booking-create';

const ROOM = { id: 1, name: 'A_01', capacity: 4, floor: 'EG', equipment: ['Kamera'] };
const DAY = nextWeekday(addDays(new Date(), 1));
const at = (hour: number) => new Date(DAY.getFullYear(), DAY.getMonth(), DAY.getDate(), hour);
const BOOKING: Booking = {
  id: 9, roomId: 1, userId: 1, userName: 'Harald Weizmann', title: 'Abschluss',
  start: at(9), end: at(11), online: false, invitees: [], onlineInvitees: [],
};

describe('BookingCreate', () => {
  let fixture: ComponentFixture<BookingCreate>;
  const createBooking = vi.fn();
  const bookings = vi.fn();

  beforeEach(async () => {
    // jsdom knows neither of these.
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }));
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    createBooking.mockReset();
    bookings.mockReset().mockResolvedValue([]);
    TestBed.configureTestingModule({
      providers: [
        provideOptimus({}),
        MessageService,
        { provide: ApiService, useValue: { createBooking, bookings, rooms: async () => [ROOM], people: async () => [] } },
      ],
    });
    TestBed.inject(Session).open({ id: 1, name: 'Harald Weizmann', firstName: 'Harald', department: '', isAdmin: false });
    await TestBed.inject(DataService).load();
    fixture = TestBed.createComponent(BookingCreate);
  });

  afterEach(() => {
    fixture.destroy();
    vi.unstubAllGlobals();
  });

  async function open(patch: Partial<BookingDraft> = {}): Promise<void> {
    fixture.componentInstance.open({
      roomId: 1, date: DAY, startTime: '09:00', endTime: '11:00', title: 'Abschluss',
      invitees: [], online: false, onlineInvitees: [], ...patch,
    });
    await fixture.whenStable();
  }

  const text = () => document.querySelector('.p-dialog')?.textContent?.replace(/\s+/g, ' ') ?? '';
  const button = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.p-dialog button')].find((b) => b.textContent?.trim() === label)!;

  it('sums up the booking above the buttons', async () => {
    await open();
    expect(document.querySelector('app-booking-footer .summary')?.textContent).toContain(summaryLine('A_01', BOOKING));
    expect(button('Buchen').disabled).toBe(false);
  });

  it('explains invalid input and does not send it', async () => {
    await open({ endTime: '08:00' });
    expect(text()).toContain('Die Endzeit muss nach der Startzeit liegen.');
    expect(button('Buchen').disabled).toBe(true);
    await fixture.componentInstance.book();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('sends once and stays on the confirmation until it is closed', async () => {
    let answer!: (b: Booking) => void;
    createBooking.mockReturnValue(new Promise<Booking>((resolve) => (answer = resolve)));
    bookings.mockResolvedValue([BOOKING]);
    const booked = signal<Booking | null>(null);
    fixture.componentInstance.booked.subscribe((b) => booked.set(b));
    await open();

    const first = fixture.componentInstance.book();
    const second = fixture.componentInstance.book();
    answer(BOOKING);
    await Promise.all([first, second]);
    await fixture.whenStable();

    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(booked()).toEqual(BOOKING);
    expect(text()).toContain('Raum ist gebucht');
    expect(text()).toContain(`${summaryLine('A_01', BOOKING)}, gebucht für Harald Weizmann`);
    expect(button('Buchung stornieren')).toBeTruthy();

    button('Fertig').click();
    expect(fixture.componentInstance.visible()).toBe(false);
  });

  it('shows who has the room on ROOM_CONFLICT and keeps the input', async () => {
    const conflict = { title: 'Vertriebsrunde', start: at(10).toISOString(), end: at(12).toISOString(), userName: 'Daniel Voss' };
    createBooking.mockRejectedValue(new ApiError('ROOM_CONFLICT', 'Belegt.', 409, { conflict }));
    await open();
    await fixture.componentInstance.book();
    await fixture.whenStable();
    expect(text()).toContain('Bereits belegt: „Vertriebsrunde“, 10:00–12:00 Uhr (Daniel Voss).');
    expect(text()).toContain('ist belegt');
    expect(fixture.componentInstance.draft()?.title).toBe('Abschluss');
  });

  it('shows any other failure inside the dialog', async () => {
    createBooking.mockRejectedValue(new ApiError('UNREACHABLE', 'Der Server ist nicht erreichbar.'));
    await open();
    await fixture.componentInstance.book();
    await fixture.whenStable();
    expect(text()).toContain('Der Server ist nicht erreichbar.');
    expect(fixture.componentInstance.visible()).toBe(true);
  });
});
