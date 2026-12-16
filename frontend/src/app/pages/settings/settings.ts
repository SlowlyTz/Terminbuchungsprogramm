import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CardModule } from '@openng/optimus-ui/card';
import { MessageModule } from '@openng/optimus-ui/message';
import { PasswordModule } from '@openng/optimus-ui/password';

import { Action } from '../../core/action';
import { ApiService } from '../../core/api.service';
import { Notify } from '../../core/notify.service';

const MIN_LENGTH = 8;

@Component({
  selector: 'app-settings',
  imports: [FormsModule, ButtonModule, CardModule, MessageModule, PasswordModule],
  templateUrl: './settings.html',
  styles: `
    form { max-width: 26rem; }
    .hint { color: var(--p-text-muted-color); font-size: 0.875rem; }
    p.hint { margin: 0 0 1rem; font-size: 1rem; }
    p-message { display: block; margin-bottom: 1rem; }
  `,
})
export class Settings {
  private readonly api = inject(ApiService);
  private readonly notify = inject(Notify);

  readonly minLength = MIN_LENGTH;
  readonly current = signal('');
  readonly next = signal('');
  readonly repeat = signal('');
  readonly submitted = signal(false);
  readonly action = new Action();
  private readonly rejected = signal<string | null>(null);

  readonly currentError = computed(() => {
    if (this.rejected() === this.current() && this.current()) return 'Das aktuelle Passwort ist falsch.';
    return this.submitted() && !this.current() ? 'Bitte geben Sie Ihr aktuelles Passwort ein.' : null;
  });
  readonly nextError = computed(() => {
    if (!this.submitted()) return null;
    if (this.next().length < MIN_LENGTH) return `Das neue Passwort braucht mindestens ${MIN_LENGTH} Zeichen.`;
    return this.next() === this.current() ? 'Das neue Passwort muss sich vom aktuellen unterscheiden.' : null;
  });
  readonly repeatError = computed(() =>
    this.submitted() && this.repeat() !== this.next() ? 'Die beiden neuen Passwörter stimmen nicht überein.' : null,
  );

  async save(): Promise<void> {
    this.submitted.set(true);
    if (this.currentError() || this.nextError() || this.repeatError()) return;

    const result = await this.action.run(() => this.api.changePassword(this.current(), this.next()));
    if (!result.ok) {
      if (result.error?.code === 'WRONG_PASSWORD') {
        this.action.error.set(null);
        this.rejected.set(this.current());
        document.getElementById('aktuell')?.focus();
      }
      return;
    }
    this.notify.success('Auf anderen Geräten müssen Sie sich neu anmelden.', 'Passwort geändert');
    this.submitted.set(false);
    for (const field of [this.current, this.next, this.repeat]) field.set('');
  }
}
