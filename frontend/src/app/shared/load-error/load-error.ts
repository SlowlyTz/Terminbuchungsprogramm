import { Component, input, output } from '@angular/core';
import { ButtonModule } from '@openng/optimus-ui/button';
import { MessageModule } from '@openng/optimus-ui/message';

/** A list could not be loaded: why, and a way to try again. */
@Component({
  selector: 'app-load-error',
  imports: [ButtonModule, MessageModule],
  template: `
    <div role="alert">
      <p-message severity="error">{{ text() }}</p-message>
    </div>
    <p-button label="Erneut versuchen" icon="pi pi-refresh" severity="secondary" [outlined]="true" (onClick)="retry.emit()" />
  `,
  styles: `
    :host { display: block; margin-bottom: 1rem; }
    p-message { display: block; margin-bottom: 0.75rem; }
  `,
})
export class LoadError {
  readonly text = input.required<string>();
  readonly retry = output<void>();
}
