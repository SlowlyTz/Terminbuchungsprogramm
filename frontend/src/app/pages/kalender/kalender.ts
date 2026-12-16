import { Component, DestroyRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MultiSelectModule } from '@openng/optimus-ui/multiselect';
import { SelectModule } from '@openng/optimus-ui/select';
import { TagModule } from '@openng/optimus-ui/tag';

import { AuthService } from '../../core/auth.service';
import {
  TimeRange,
  WINDOW_DAYS_AHEAD,
  addDays,
  isWeekend,
  nextFreeSlot,
  nextRepeat,
  startOfDay,
  startOfWeek,
  toTime,
} from '../../core/booking-rules';
import { DataService } from '../../core/data.service';
import { Booking, BookingDraft, Invitee, Room } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { BookingCreate } from '../../shared/booking-create/booking-create';
import { BookingDialogs } from '../../shared/booking-dialogs/booking-dialogs';
import { EmptyState } from '../../shared/empty-state/empty-state';
import { WeekCalendar } from '../../shared/week-calendar/week-calendar';

const MOBILE_QUERY = '(max-width: 767px)';
const STORAGE_KEY = 'raumbuchung.kalender';
const HIGHLIGHT_MS = 2000;
/** Weeks the calendar goes back; older bookings are not loaded. */
const WEEKS_BACK = 8;

/** Thresholds for the capacity filter; friendlier than a free number field. */
const CAPACITY_STEPS = [4, 6, 8, 10, 12, 20, 30, 60, 100];

@Component({
  selector: 'app-kalender',
  imports: [
    FormsModule,
    ButtonModule,
    MultiSelectModule,
    SelectModule,
    TagModule,
    BookingCreate,
    BookingDialogs,
    EmptyState,
    WeekCalendar,
  ],
  templateUrl: './kalender.html',
  styleUrl: './kalender.scss',
  host: { '(document:keydown)': 'onShortcut($event)' },
})
export class Kalender {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);
  private readonly notify = inject(Notify);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly createDialog = viewChild.required(BookingCreate);

  readonly user = this.auth.user;
  /** Room and filters from the last visit; `?raum=` still wins. */
  private readonly stored = storedSelection(this.user().id);

  // Query params bound by the router: ?raum=<id>&vorlage=<bookingId>
  readonly raum = input<string>();
  readonly vorlage = input<string>();

  readonly roomId = signal<number | null>(this.stored.roomId);
  readonly room = computed(() => this.data.roomById().get(this.roomId() ?? 0) ?? null);
  readonly weekStart = signal(startOfWeek(new Date()));
  readonly dayIndex = signal(weekdayIndex(new Date()));
  readonly isMobile = signal(false);

  // --- Filters -------------------------------------------------------------
  readonly equipmentFilter = signal<string[]>(this.stored.equipment);
  readonly floorFilter = signal<string[]>(this.stored.floors);
  readonly minCapacity = signal(this.stored.minCapacity);

  readonly equipmentOptions = computed(() => [...new Set(this.data.rooms().flatMap((r) => r.equipment))].sort());
  readonly floorOptions = computed(() =>
    [...new Set(this.data.rooms().map((r) => r.floor))].filter((f) => f !== '').sort(),
  );
  /** Only steps that at least one room reaches. */
  readonly capacityOptions = computed(() => {
    const largest = Math.max(0, ...this.data.rooms().map((r) => r.capacity));
    const steps = CAPACITY_STEPS.filter((n) => n <= largest);
    return [{ label: 'Beliebig', value: 0 }, ...steps.map((n) => ({ label: `ab ${n} Personen`, value: n }))];
  });

  readonly rooms = computed(() => {
    const equipment = this.equipmentFilter();
    const floors = this.floorFilter();
    const min = this.minCapacity();
    return this.data
      .rooms()
      .filter((r) => r.capacity >= min)
      .filter((r) => floors.length === 0 || floors.includes(r.floor))
      .filter((r) => equipment.length === 0 || equipment.every((e) => r.equipment.includes(e)));
  });

  readonly totalRooms = computed(() => this.data.rooms().length);
  readonly filterActive = computed(() => this.equipmentFilter().length > 0 || this.floorFilter().length > 0 || this.minCapacity() > 0);
  readonly roomMeta = (r: Room) => [r.floor, `bis ${r.capacity} Personen`, r.equipment.join(', ')].filter(Boolean).join(' · ');

  /** Booking that was just made or moved, briefly highlighted in the calendar. */
  readonly highlightId = signal<number | null>(null);
  private highlightTimer?: ReturnType<typeof setTimeout>;

  readonly weekDays = computed(() => Array.from({ length: 5 }, (_, i) => addDays(this.weekStart(), i)));
  readonly visibleDays = computed(() => (this.isMobile() ? [this.weekDays()[this.dayIndex()]] : this.weekDays()));
  readonly roomBookings = computed(() => this.data.bookings().filter((b) => b.roomId === this.roomId()));

  // Outside of the loaded bookings every room would look free.
  readonly canGoBack = computed(
    () => this.weekStart() > addDays(startOfWeek(new Date()), -7 * WEEKS_BACK) || (this.isMobile() && this.dayIndex() > 0),
  );
  readonly canGoOn = computed(() => {
    const lastShown = this.visibleDays().at(-1)!;
    return addDays(lastShown, this.isMobile() ? 1 : 3) <= addDays(startOfDay(new Date()), WINDOW_DAYS_AHEAD);
  });

  constructor() {
    const mq = window.matchMedia(MOBILE_QUERY);
    this.isMobile.set(mq.matches);
    const listener = (e: MediaQueryListEvent) => this.isMobile.set(e.matches);
    mq.addEventListener('change', listener);
    this.destroyRef.onDestroy(() => {
      mq.removeEventListener('change', listener);
      clearTimeout(this.highlightTimer);
    });

    // Only the query params trigger this; new bookings must not reopen the template.
    effect(() => {
      const preset = Number(this.raum());
      const templateId = Number(this.vorlage());
      untracked(() => {
        if (!this.data.roomById().has(preset)) return;
        this.selectRoom(preset);
        const template = this.data.bookingById().get(templateId);
        if (!template) return;
        this.repeat(template);
        // Otherwise a reload would open the dialog again.
        void this.router.navigate([], { queryParams: {}, replaceUrl: true });
      });
    });

    // Keep the selection honest: there is always a room while any passes the filters.
    let previousName = '';
    effect(() => {
      const list = this.rooms();
      const current = this.room();
      if (current) previousName = current.name;
      if (current ? list.some((r) => r.id === current.id) : list.length === 0) return;
      const next = list[0] ?? null;
      this.roomId.set(next?.id ?? null);
      if (!previousName) return;
      const reason = current ? 'passt nicht zu den Filtern' : 'gibt es nicht mehr';
      this.notify.info(
        next ? `Raum ${previousName} ${reason}, jetzt Raum ${next.name}.` : `Raum ${previousName} ${reason}.`,
        next ? 'Raum gewechselt' : 'Raum abgewählt',
      );
      previousName = '';
    });

    effect(() =>
      rememberSelection({
        userId: this.user().id,
        roomId: this.roomId(),
        equipment: this.equipmentFilter(),
        floors: this.floorFilter(),
        minCapacity: this.minCapacity(),
      }),
    );
  }

  /** Shows a room even if the filters would hide it. */
  private selectRoom(id: number): void {
    if (!this.rooms().some((r) => r.id === id)) this.clearFilters();
    this.roomId.set(id);
  }

  clearFilters(): void {
    this.equipmentFilter.set([]);
    this.floorFilter.set([]);
    this.minCapacity.set(0);
  }

  previousWeek(): void {
    if (this.canGoBack()) this.weekStart.update((d) => addDays(d, -7));
  }
  nextWeek(): void {
    if (this.canGoOn()) this.weekStart.update((d) => addDays(d, 7));
  }
  today(): void {
    this.showDay(new Date());
  }
  previousDay(): void {
    if (this.dayIndex() > 0) this.dayIndex.update((i) => i - 1);
    else if (this.canGoBack()) this.showDay(addDays(this.weekStart(), -3));
  }
  nextDay(): void {
    if (this.dayIndex() < 4) this.dayIndex.update((i) => i + 1);
    else if (this.canGoOn()) this.showDay(addDays(this.weekStart(), 7));
  }

  /** Shows the week (or, on mobile, the day) containing `d`. */
  private showDay(d: Date): void {
    this.weekStart.set(startOfWeek(d));
    this.dayIndex.set(weekdayIndex(d));
  }

  // --- Booking -------------------------------------------------------------

  startDraft(range: TimeRange, template?: Booking): void {
    const room = this.room();
    if (!room) return;
    // Colleagues who have left since cannot be invited again, and replies start over.
    const people = this.data.people();
    const copy = (list: Invitee[] = []) => people.filter((p) => list.some((i) => i.id === p.id));
    const draft: BookingDraft = {
      roomId: room.id,
      date: startOfDay(range.start),
      startTime: toTime(range.start),
      endTime: toTime(range.end),
      title: template?.title ?? '',
      invitees: copy(template?.invitees),
      online: template?.online ?? false,
      onlineInvitees: copy(template?.onlineInvitees),
    };
    this.createDialog().open(draft);
  }

  /** Same room and time on the next day they are free. */
  private repeat(template: Booking): void {
    const range = nextRepeat(template, new Date(), (s, e) => !!this.data.findConflict(template.roomId, s, e));
    this.showDay(range.start);
    this.startDraft(range, template);
  }

  /** Keyboard shortcut N: the next free hour from now or the shown week. */
  newAtNextFreeSlot(): void {
    const r = this.room();
    if (!r) return;
    const slot = nextFreeSlot(this.weekStart(), new Date(), (s, e) => !!this.data.findConflict(r.id, s, e));
    if (!slot) {
      this.notify.info(`Raum ${r.name} hat in den nächsten vier Wochen keine freie Stunde.`, 'Kein freier Termin');
      return;
    }
    this.showDay(slot.start);
    this.startDraft(slot);
  }

  /** After booking or editing: go to where the booking now is and let it glow. */
  showBooking(b: Booking): void {
    this.selectRoom(b.roomId);
    this.showDay(b.start);
    clearTimeout(this.highlightTimer);
    this.highlightId.set(b.id);
    this.highlightTimer = setTimeout(() => this.highlightId.set(null), HIGHLIGHT_MS);
  }

  onShortcut(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (isEditable(e.target) || document.querySelector('.p-dialog') || !this.room()) return;
    switch (e.key.toLowerCase()) {
      case 'arrowleft':
        if (this.isMobile()) this.previousDay();
        else this.previousWeek();
        break;
      case 'arrowright':
        if (this.isMobile()) this.nextDay();
        else this.nextWeek();
        break;
      case 't':
        this.today();
        break;
      case 'n':
        this.newAtNextFreeSlot();
        break;
      default:
        return;
    }
    e.preventDefault();
  }
}

interface StoredSelection {
  userId: number;
  roomId: number | null;
  equipment: string[];
  floors: string[];
  minCapacity: number;
}

/** Someone else's selection on a shared computer is ignored. */
function storedSelection(userId: number): StoredSelection {
  const fallback: StoredSelection = { userId, roomId: null, equipment: [], floors: [], minCapacity: 0 };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || raw.userId !== userId) return fallback;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    return {
      userId,
      roomId: typeof raw.roomId === 'number' ? raw.roomId : null,
      equipment: strings(raw.equipment),
      floors: strings(raw.floors),
      minCapacity: typeof raw.minCapacity === 'number' ? raw.minCapacity : 0,
    };
  } catch {
    return fallback;
  }
}

function rememberSelection(selection: StoredSelection): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selection));
  } catch {
    // Storage may be unavailable (private mode); the page then starts with the first room.
  }
}

/** Focus is in something that takes typing, so single-key shortcuts must stay out of the way. */
function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      !!target.closest('input, textarea, select, [role="combobox"], [role="listbox"]'))
  );
}

/** 0 = Monday; a weekend shows the following Monday. */
function weekdayIndex(d: Date): number {
  return isWeekend(d) ? 0 : d.getDay() - 1;
}
