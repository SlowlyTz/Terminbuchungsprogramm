import { Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';

/** Foot of the booking dialogs: what is about to be booked, right above the buttons. */
@Component({
  selector: 'app-booking-footer',
  imports: [ButtonModule],
  template: `
    <p class="summary" [class.is-taken]="taken()" role="status">
      @if (summary(); as text) {
        <i [class]="taken() ? 'pi pi-ban' : 'pi pi-calendar'" aria-hidden="true"></i>
        <span><strong>{{ text }}</strong>{{ taken() ? ' ist belegt' : '' }}</span>
      } @else {
        <i class="pi pi-info-circle" aria-hidden="true"></i>
        <span>Bitte die Angaben oben prüfen.</span>
      }
    </p>
    <div class="buttons">
      <p-button label="Abbrechen" severity="secondary" [outlined]="true" [disabled]="busy()" (onClick)="dismiss.emit()" />
      <p-button [label]="action()" icon="pi pi-check" [loading]="busy()" [disabled]="disabled()" (onClick)="confirm.emit()" />
    </div>
  `,
  styles: `
    :host { display: block; width: 100%; }

    .summary {
      display: flex;
      align-items: baseline;
      gap: 0.5rem;
      margin: 0 0 1rem;
      padding: 0.625rem 0.875rem;
      border-radius: 0.5rem;
      background: var(--p-highlight-background);
      color: var(--p-text-color);

      &.is-taken { background: color-mix(in srgb, var(--p-red-500, #ef4444) 14%, var(--p-content-background)); }
    }

    .buttons { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 0.5rem; }
  `,
})
export class BookingFooter {
  readonly summary = input.required<string | null>();
  readonly taken = input(false);
  readonly action = input.required<string>();
  readonly busy = input(false);
  readonly disabled = input(false);

  readonly dismiss = output<void>();
  readonly confirm = output<void>();
}
