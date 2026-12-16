import { Injectable, inject, signal } from '@angular/core';

import { AdminOptions, ApiService, UserInput } from './api.service';
import { DataService } from './data.service';
import { AdminUser, AuditEntry } from './models';
import { Session } from './session';

const NO_OPTIONS: AdminOptions = { departments: [], equipment: [], floors: [] };

/** Data of the administration area; each page loads what it shows when it is opened. */
@Injectable({ providedIn: 'root' })
export class AdminDataService {
  private readonly api = inject(ApiService);
  private readonly session = inject(Session);
  private readonly data = inject(DataService);

  private readonly _users = signal<AdminUser[]>([]);
  private readonly _audit = signal<AuditEntry[]>([]);
  private readonly _options = signal<AdminOptions>(NO_OPTIONS);

  readonly users = this._users.asReadonly();
  readonly audit = this._audit.asReadonly();
  readonly options = this._options.asReadonly();

  constructor() {
    this.session.onReset(() => {
      this._users.set([]);
      this._audit.set([]);
      this._options.set(NO_OPTIONS);
    });
  }

  async loadUsers(): Promise<void> {
    await this.session.apply(this.api.users(), (list) => this._users.set(list));
  }

  async loadAudit(): Promise<void> {
    await this.session.apply(this.api.audit(), (list) => this._audit.set(list));
  }

  async loadOptions(): Promise<void> {
    await this.session.apply(this.api.adminOptions(), (options) => this._options.set(options));
  }

  async createUser(user: UserInput): Promise<{ user: AdminUser; initialPassword: string }> {
    const created = await this.session.apply(this.api.createUser(user), (res) =>
      this._users.update((list) => [...list, res.user]),
    );
    this.peopleChanged();
    return created;
  }

  async updateUser(id: number, user: UserInput): Promise<AdminUser> {
    return this.replace(id, this.api.updateUser(id, user));
  }

  async setActive(id: number, active: boolean): Promise<AdminUser> {
    return this.replace(id, this.api.setActive(id, active));
  }

  /** Returns the new one-time password; the person is signed out everywhere. */
  resetPassword(id: number): Promise<string> {
    return this.api.resetPassword(id);
  }

  private async replace(id: number, request: Promise<AdminUser>): Promise<AdminUser> {
    const updated = await this.session.apply(request, (user) =>
      this._users.update((list) => list.map((u) => (u.id === id ? user : u))),
    );
    this.peopleChanged();
    return updated;
  }

  /** Names and active accounts also show up in invitations and bookings. */
  private peopleChanged(): void {
    this.data.refreshPeople().catch(() => undefined);
    this.data.refreshBookings().catch(() => undefined);
  }
}
