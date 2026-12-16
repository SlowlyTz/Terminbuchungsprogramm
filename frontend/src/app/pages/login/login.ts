import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ButtonModule } from '@openng/optimus-ui/button';
import { CheckboxModule } from '@openng/optimus-ui/checkbox';
import { InputTextModule } from '@openng/optimus-ui/inputtext';
import { MessageModule } from '@openng/optimus-ui/message';
import { PasswordModule } from '@openng/optimus-ui/password';

import { Action } from '../../core/action';
import { ApiError } from '../../core/api-error';
import { ApiService, AppConfig } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { toTime } from '../../core/booking-rules';
import { safeReturnUrl } from '../../core/return-url';
import { ThemeService } from '../../core/theme.service';

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

@Component({
  selector: 'app-login',
  imports: [FormsModule, RouterLink, ButtonModule, CheckboxModule, InputTextModule, MessageModule, PasswordModule],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  readonly theme = inject(ThemeService);

  /** Where to continue after signing in; set by the guard as ?weiter=<url>. */
  readonly weiter = input<string>();

  /** Accounts for presentations; stays null unless the server runs in demo mode. */
  readonly demo = signal<AppConfig | null>(null);

  readonly email = signal('');
  readonly password = signal('');
  readonly remember = signal(false);
  readonly submitted = signal(false);

  private readonly action = new Action();
  readonly busy = this.action.busy;
  readonly errorText = signal<string | null>(null);
  /** Sent by the server only when the account is about to be locked. */
  readonly remainingAttempts = signal<number | null>(null);

  readonly emailInvalid = computed(() => this.submitted() && !EMAIL_PATTERN.test(this.email().trim()));
  readonly emailMissing = computed(() => this.submitted() && this.email().trim() === '');
  readonly passwordMissing = computed(() => this.submitted() && this.password() === '');

  constructor() {
    // Without an answer the page simply shows no demo accounts; signing in reports the problem.
    this.api.config().then(
      (config) => this.demo.set(config.demoMode && config.demoAccounts?.length ? config : null),
      () => undefined,
    );
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.submitted.set(true);
    this.errorText.set(null);
    this.remainingAttempts.set(null);
    if (this.emailInvalid() || this.passwordMissing()) return;

    const result = await this.action.run(() => this.auth.login(this.email(), this.password(), this.remember()));
    if (result.ok) {
      await this.router.navigateByUrl(safeReturnUrl(this.weiter()));
      return;
    }
    if (!result.error) return;

    this.errorText.set(messageFor(result.error));
    if (result.error.offline) return; // the password was not the problem, so it stays

    const remaining = result.error.extra['remainingAttempts'];
    this.remainingAttempts.set(typeof remaining === 'number' && remaining > 0 ? remaining : null);
    this.password.set('');
    this.submitted.set(false);
    // Send the caret back to the password field so a retry needs no mouse.
    setTimeout(() => document.getElementById('passwort')?.focus());
  }

  /** Demo shortcut: fills in the account and signs in right away. */
  useDemoAccount(email: string): void {
    if (this.busy()) return;
    this.email.set(email);
    this.password.set(this.demo()?.demoPassword ?? '');
    if (this.password()) void this.submit();
  }
}

function messageFor(error: ApiError): string {
  const until = new Date(String(error.extra['lockedUntil'] ?? ''));
  if (error.code === 'ACCOUNT_LOCKED' && !isNaN(until.getTime())) {
    return `Zu viele Fehlversuche. Das Konto ist bis ${toTime(until)} Uhr gesperrt.`;
  }
  return error.message;
}
