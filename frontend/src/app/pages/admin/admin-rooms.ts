import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { InputNumberModule } from '@openng/optimus-ui/inputnumber';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { MultiSelectModule } from '@openng/optimus-ui/multiselect';
import { SelectModule } from '@openng/optimus-ui/select';
import { TableModule } from '@openng/optimus-ui/table';
import { TagModule } from '@openng/optimus-ui/tag';

import { Action } from '../../core/action';
import { AdminDataService } from '../../core/admin-data.service';
import { Clock } from '../../core/clock.service';
import { DataService } from '../../core/data.service';
import { Room } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { EmptyState } from '../../shared/empty-state/empty-state';
import { LoadError } from '../../shared/load-error/load-error';

interface RoomDraft {
  name: string;
  floor: string | null;
  capacity: number | null;
  equipment: string[];
}

const EMPTY_DRAFT: RoomDraft = { name: '', floor: null, capacity: null, equipment: [] };

@Component({
  selector: 'app-admin-rooms',
  imports: [
    FormsModule,
    ButtonModule,
    DialogModule,
    InputNumberModule,
    InputTextModule,
    MessageModule,
    MultiSelectModule,
    SelectModule,
    TableModule,
    TagModule,
    EmptyState,
    LoadError,
  ],
  templateUrl: './admin-rooms.html',
  styleUrl: './admin-rooms.scss',
})
export class AdminRooms {
  readonly data = inject(DataService);
  private readonly admin = inject(AdminDataService);
  private readonly clock = inject(Clock);
  private readonly notify = inject(Notify);

  readonly loading = new Action();
  readonly saving = new Action();
  readonly deleting = new Action();

  // A room may have something that is no longer offered for new ones.
  readonly floors = computed(() => merged(this.admin.options().floors, [this.draft().floor ?? '']));
  readonly equipmentOptions = computed(() => merged(this.admin.options().equipment, this.draft().equipment));

  /** Room being edited; null while the dialog is closed, 0 means "new room". */
  readonly editingId = signal<number | null>(null);
  readonly draft = signal<RoomDraft>({ ...EMPTY_DRAFT });
  readonly submitted = signal(false);
  readonly toDelete = signal<Room | null>(null);
  /** Name the server refused, and why; it may belong to a deleted room. */
  private readonly refused = signal<{ name: string; reason: string } | null>(null);

  readonly dialogOpen = computed(() => this.editingId() !== null);
  readonly isNew = computed(() => this.editingId() === 0);

  /** Why the name cannot be used, or null. */
  readonly nameTaken = computed(() => {
    const name = this.draft().name.trim().toLowerCase();
    const id = this.editingId();
    if (name === '') return null;
    if (this.data.rooms().some((r) => r.id !== id && r.name.toLowerCase() === name)) return 'Diesen Raumnamen gibt es bereits.';
    return this.refused()?.name === name ? this.refused()!.reason : null;
  });
  readonly invalid = computed(() => {
    const d = this.draft();
    return d.name.trim() === '' || !d.floor || !d.capacity || d.capacity < 1 || this.nameTaken() !== null;
  });

  /** Future bookings block deletion; showing the count explains why. */
  readonly blockingBookings = computed(() => {
    const r = this.toDelete();
    return r ? this.data.futureBookings(r.id, this.clock.now()).length : 0;
  });

  constructor() {
    this.load();
  }

  load(): void {
    void this.loading.run(() => this.admin.loadOptions());
  }

  bookingCount(roomId: number): number {
    return this.data.futureBookings(roomId, this.clock.now()).length;
  }

  newRoom(): void {
    this.openDialog(0, { ...EMPTY_DRAFT });
  }

  editRoom(r: Room): void {
    this.openDialog(r.id, { name: r.name, floor: r.floor, capacity: r.capacity, equipment: [...r.equipment] });
  }

  private openDialog(id: number, draft: RoomDraft): void {
    this.draft.set(draft);
    this.submitted.set(false);
    this.refused.set(null);
    this.saving.error.set(null);
    this.editingId.set(id);
  }

  askDelete(r: Room): void {
    this.deleting.error.set(null);
    this.toDelete.set(r);
  }

  patch(p: Partial<RoomDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  async save(): Promise<void> {
    this.submitted.set(true);
    const id = this.editingId();
    if (id === null || this.invalid()) return;

    const d = this.draft();
    const values = { name: d.name.trim(), floor: d.floor!, capacity: d.capacity!, equipment: d.equipment };
    const result = await this.saving.run(() =>
      id === 0 ? this.data.createRoom(values) : this.data.updateRoom(id, values),
    );
    if (!result.ok) {
      if (result.error?.code === 'NAME_TAKEN') {
        this.refused.set({ name: values.name.toLowerCase(), reason: result.error.message });
        this.saving.error.set(null);
        document.getElementById('raum-name')?.focus();
      }
      if (this.editingId() !== id) this.reportClosed(result.error?.message);
      return;
    }
    const { name } = result.value;
    if (id === 0) this.notify.success(`Raum ${name} kann jetzt gebucht werden.`, 'Raum angelegt');
    else this.notify.success(`Raum ${name}.`, 'Änderungen gespeichert');
    this.editingId.set(null);
  }

  async confirmDelete(): Promise<void> {
    const r = this.toDelete();
    if (!r || this.blockingBookings() > 0) return;
    const result = await this.deleting.run(() => this.data.deleteRoom(r.id));
    if (!result.ok) {
      if (!this.toDelete()) this.reportClosed(result.error?.message);
      return;
    }
    this.notify.success(`Raum ${r.name} wurde gelöscht.`, 'Raum gelöscht');
    this.toDelete.set(null);
  }

  /** The dialog was closed while waiting; the failure must still be seen. */
  private reportClosed(message?: string): void {
    if (message) this.notify.error(message, 'Nicht gespeichert');
  }
}

function merged(options: string[], current: string[]): string[] {
  return [...new Set([...options, ...current])].filter((o) => o !== '');
}
