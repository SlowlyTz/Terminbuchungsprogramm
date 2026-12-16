import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { DialogModule } from '@openng/optimus-ui/dialog';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { RadioButtonModule } from '@openng/optimus-ui/radiobutton';
import { SelectModule } from '@openng/optimus-ui/select';

import { Action } from '../../core/action';
import { AdminDataService } from '../../core/admin-data.service';
import { AdminUser, ROLE_LABELS, Role } from '../../core/models';
import { LoadError } from '../../shared/load-error/load-error';
import { OneTimePassword } from '../../shared/one-time-password/one-time-password';

interface Draft {
  firstName: string;
  lastName: string;
  email: string;
  department: string | null;
  role: Role;
}

@Component({
  selector: 'app-admin-user-new',
  imports: [FormsModule, RouterLink, ButtonModule, DialogModule, InputTextModule, MessageModule, RadioButtonModule, SelectModule, LoadError, OneTimePassword],
  templateUrl: './admin-user-new.html',
  styleUrl: './admin-user-new.scss',
})
export class AdminUserNew {
  private readonly admin = inject(AdminDataService);

  readonly roleLabels = ROLE_LABELS;
  readonly departments = computed(() => this.admin.options().departments);
  readonly loading = new Action();
  readonly saving = new Action();

  readonly draft = signal<Draft>({ firstName: '', lastName: '', email: '', department: null, role: 'nutzer' });
  readonly reviewOpen = signal(false);
  readonly created = signal<AdminUser | null>(null);
  readonly initialPassword = signal('');
  /** Address the server refused because another account uses it. */
  private readonly refusedEmail = signal<string | null>(null);
  readonly emailTaken = computed(() => this.draft().email.trim().toLowerCase() === this.refusedEmail());

  readonly invalid = computed(() => {
    const d = this.draft();
    return !d.firstName.trim() || !d.lastName.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim()) || !d.department?.trim();
  });

  constructor() {
    this.load();
  }

  load(): void {
    void this.loading.run(() => this.admin.loadOptions());
  }

  patch(p: Partial<Draft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  suggestEmail(): void {
    const d = this.draft();
    if (d.email || !d.firstName || !d.lastName) return;
    const slug = (s: string) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
    this.patch({ email: `${slug(d.firstName)}.${slug(d.lastName)}@firma.de` });
  }

  review(): void {
    if (this.invalid() || this.emailTaken()) return;
    this.saving.error.set(null);
    this.reviewOpen.set(true);
  }

  async confirm(): Promise<void> {
    const d = this.draft();
    const values = {
      firstName: d.firstName.trim(),
      lastName: d.lastName.trim(),
      email: d.email.trim(),
      department: d.department!.trim(),
      role: d.role,
    };
    const result = await this.saving.run(() => this.admin.createUser(values));
    if (!result.ok) {
      if (result.error?.code === 'EMAIL_TAKEN') {
        this.refusedEmail.set(values.email.toLowerCase());
        this.saving.error.set(null);
        this.reviewOpen.set(false);
        setTimeout(() => document.getElementById('email')?.focus());
      }
      return;
    }
    this.reviewOpen.set(false);
    this.initialPassword.set(result.value.initialPassword);
    this.created.set(result.value.user);
    setTimeout(() => document.getElementById('benutzer-angelegt')?.focus());
  }

  reset(): void {
    this.draft.set({ firstName: '', lastName: '', email: '', department: null, role: 'nutzer' });
    this.created.set(null);
    this.initialPassword.set('');
  }
}
