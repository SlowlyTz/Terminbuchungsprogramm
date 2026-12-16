import { Clipboard } from '@angular/cdk/clipboard';
import { Component, inject, input, signal } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';

/** A password the server reveals only once, with a button to copy it. */
@Component({
  selector: 'app-one-time-password',
  imports: [ButtonModule],
  template: `
    <div class="row">
      <span id="einmal-label" class="label">Neues Passwort</span>
      <code aria-labelledby="einmal-label">{{ password() }}</code>
      <p-button
        [label]="copied() ? 'Kopiert' : 'Kopieren'"
        [icon]="copied() ? 'pi pi-check' : 'pi pi-copy'"
        severity="secondary"
        [outlined]="true"
        (onClick)="copy()"
      />
      <span class="visually-hidden" role="status">{{ copied() ? 'Passwort kopiert' : '' }}</span>
    </div>
    <p>
      Das Passwort wird nur jetzt angezeigt. Geben Sie es {{ name() }} persönlich weiter; ändern lässt es sich unter
      „Einstellungen“.
    </p>
  `,
  styles: `
    :host { display: block; }

    .row {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
      padding: 0.75rem 1rem;
      border: 1px solid var(--p-content-border-color);
      border-radius: 0.5rem;
      background: var(--app-surface-muted);
      color: var(--p-text-color);
    }

    .label { font-weight: 600; }
    code { flex: 1; font-size: 1.25rem; font-weight: 700; overflow-wrap: anywhere; user-select: all; }
    p { margin: 0.75rem 0 0; }
  `,
})
export class OneTimePassword {
  private readonly clipboard = inject(Clipboard);

  readonly password = input.required<string>();
  /** Who gets the password. */
  readonly name = input.required<string>();

  readonly copied = signal(false);

  copy(): void {
    this.copied.set(this.clipboard.copy(this.password()));
  }
}
