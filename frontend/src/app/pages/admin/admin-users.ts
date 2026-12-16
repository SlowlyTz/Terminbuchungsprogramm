import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { IconFieldModule } from '@openng/optimus-ui/iconfield';
import { InputIconModule } from '@openng/optimus-ui/inputicon';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { SelectModule } from '@openng/optimus-ui/select';
import { TableModule } from '@openng/optimus-ui/table';
import { TagModule } from '@openng/optimus-ui/tag';

import { Action } from '../../core/action';
import { AdminDataService } from '../../core/admin-data.service';
import { AuthService } from '../../core/auth.service';
import { AdminUser, ROLE_LABELS, Role } from '../../core/models';
import { Notify } from '../../core/notify.service';
import { EmptyState } from '../../shared/empty-state/empty-state';
import { LoadError } from '../../shared/load-error/load-error';
import { OneTimePassword } from '../../shared/one-time-password/one-time-password';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

interface UserDraft {
  firstName: string;
  lastName: string;
  email: string;
  department: string | null;
  role: Role;
}

@Component({
  selector: 'app-admin-users',
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    ButtonModule,
    DialogModule,
    IconFieldModule,
    InputIconModule,
    InputTextModule,
    MessageModule,
    SelectModule,
    TableModule,
    TagModule,
    EmptyState,
    LoadError,
    OneTimePassword,
  ],
  templateUrl: './admin-users.html',
  styleUrl: './admin-users.scss',
})
export class AdminUsers {
  private readonly admin = inject(AdminDataService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(Notify);

  readonly roleLabel = (r: Role) => ROLE_LABELS[r];
  readonly loading = new Action();
  /** The user's department stays selectable even if it is no longer offered. */
  readonly departments = computed(() => {
    const current = this.draft()?.department;
    const list = this.admin.options().departments;
    return current && !list.includes(current) ? [current, ...list] : list;
  });
  readonly query = signal('');
  readonly roleFilter = signal<Role | null>(null);
  readonly roleOptions = [
    { label: 'Alle Rollen', value: null },
    { label: 'Nutzer', value: 'nutzer' },
    { label: 'Admin', value: 'admin' },
  ];
  readonly roleChoices = [
    { label: 'Nutzer', value: 'nutzer' },
    { label: 'Admin', value: 'admin' },
  ];

  readonly users = computed(() => {
    const q = this.query().trim().toLowerCase();
    const role = this.roleFilter();
    return this.admin
      .users()
      .filter((u) => !role || u.role === role)
      .filter((u) => !q || `${u.firstName} ${u.lastName} ${u.email} ${u.department}`.toLowerCase().includes(q))
      .sort((a, b) => a.lastName.localeCompare(b.lastName, 'de'));
  });

  readonly total = computed(() => this.admin.users().length);
  readonly adminCount = computed(() => this.admin.users().filter((u) => u.role === 'admin').length);
  readonly filterActive = computed(() => this.query().trim() !== '' || this.roleFilter() !== null);

  // --- Edit dialog ---------------------------------------------------------
  readonly editing = signal<AdminUser | null>(null);
  readonly draft = signal<UserDraft | null>(null);
  readonly submitted = signal(false);

  readonly invalid = computed(() => {
    const d = this.draft();
    if (!d) return true;
    return !d.firstName.trim() || !d.lastName.trim() || !EMAIL_PATTERN.test(d.email.trim()) || !d.department;
  });

  readonly saving = new Action();
  /** Address the server refused because another account uses it. */
  private readonly refusedEmail = signal<string | null>(null);
  readonly emailError = computed(() => {
    const email = this.draft()?.email.trim() ?? '';
    if (email && email.toLowerCase() === this.refusedEmail()) return 'Diese E-Mail-Adresse gehört schon zu einem anderen Konto.';
    if (!this.submitted()) return null;
    if (!email) return 'Pflichtfeld.';
    return EMAIL_PATTERN.test(email) ? null : 'Das ist keine gültige E-Mail-Adresse.';
  });

  /** Locking or demoting yourself would shut you out, so neither is offered. */
  readonly isSelf = (u: AdminUser | null) => u?.id === this.auth.user().id;

  // --- Lock and unlock -------------------------------------------------------
  readonly toToggle = signal<AdminUser | null>(null);
  readonly toggling = new Action();

  // --- New password ----------------------------------------------------------
  readonly resetFor = signal<AdminUser | null>(null);
  readonly resetting = new Action();
  readonly newPassword = signal<string | null>(null);

  constructor() {
    this.load();
  }

  load(): void {
    void this.loading.run(() => Promise.all([this.admin.loadUsers(), this.admin.loadOptions()]));
  }

  clearFilters(): void {
    this.query.set('');
    this.roleFilter.set(null);
  }

  edit(u: AdminUser): void {
    this.editing.set(u);
    this.draft.set({ firstName: u.firstName, lastName: u.lastName, email: u.email, department: u.department, role: u.role });
    this.submitted.set(false);
    this.refusedEmail.set(null);
    this.saving.error.set(null);
  }

  closeEdit(): void {
    this.editing.set(null);
    this.draft.set(null);
  }

  patch(p: Partial<UserDraft>): void {
    this.draft.update((d) => (d ? { ...d, ...p } : d));
  }

  async save(): Promise<void> {
    this.submitted.set(true);
    const u = this.editing();
    const d = this.draft();
    if (!u || !d || this.invalid() || this.emailError()) return;

    const values = {
      firstName: d.firstName.trim(),
      lastName: d.lastName.trim(),
      email: d.email.trim(),
      department: d.department!,
      role: d.role,
    };
    const result = await this.saving.run(() => this.admin.updateUser(u.id, values));
    if (!result.ok) {
      if (result.error?.code === 'EMAIL_TAKEN') {
        this.refusedEmail.set(values.email.toLowerCase());
        this.saving.error.set(null);
        document.getElementById('mail')?.focus();
      }
      if (this.editing() !== u) this.reportClosed(result.error?.message);
      return;
    }
    this.notify.success(`${values.firstName} ${values.lastName}.`, 'Änderungen gespeichert');
    this.closeEdit();
    // Your own name is also shown in the sidebar.
    if (this.isSelf(u)) void this.auth.verify();
  }

  askToggle(u: AdminUser): void {
    this.toggling.error.set(null);
    this.toToggle.set(u);
  }

  async confirmToggle(): Promise<void> {
    const u = this.toToggle();
    if (!u) return;
    const result = await this.toggling.run(() => this.admin.setActive(u.id, !u.active));
    if (!result.ok) {
      if (!this.toToggle()) this.reportClosed(result.error?.message);
      return;
    }
    this.notify.success(
      u.active ? `${u.firstName} ${u.lastName} kann sich nicht mehr anmelden.` : `${u.firstName} ${u.lastName} kann sich wieder anmelden.`,
      u.active ? 'Konto gesperrt' : 'Konto entsperrt',
    );
    this.toToggle.set(null);
  }

  askReset(u: AdminUser): void {
    this.resetting.error.set(null);
    this.newPassword.set(null);
    this.resetFor.set(u);
  }

  async confirmReset(): Promise<void> {
    const u = this.resetFor();
    if (!u || this.newPassword()) return;
    const result = await this.resetting.run(() => this.admin.resetPassword(u.id));
    if (!result.ok) {
      if (!this.resetFor()) this.reportClosed(result.error?.message);
      return;
    }
    this.newPassword.set(result.value);
    // Without the dialog the password would be lost unseen.
    this.resetFor.set(u);
  }

  /** The dialog was closed while waiting; the failure must still be seen. */
  private reportClosed(message?: string): void {
    if (message) this.notify.error(message, 'Nicht gespeichert');
  }

  closeReset(): void {
    this.resetFor.set(null);
    this.newPassword.set(null);
  }
}
