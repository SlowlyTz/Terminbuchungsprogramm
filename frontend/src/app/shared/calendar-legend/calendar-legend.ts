import { Component } from '@angular/core';

/** Explains the colors of the calendar. */
@Component({
  selector: 'app-calendar-legend',
  host: { 'aria-hidden': 'true' },
  template: `
    <span class="item"><span class="swatch swatch--free"></span> frei</span>
    <span class="item"><span class="swatch swatch--booked"></span> belegt</span>
    <span class="item"><span class="swatch swatch--own"></span> eigene Buchung</span>
  `,
  styles: `
    :host {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
      margin-bottom: 0.75rem;
      font-size: 0.9375rem;
      color: var(--p-text-muted-color);
    }

    .item { display: inline-flex; align-items: center; gap: 0.375rem; }

    .swatch {
      width: 1rem;
      height: 1rem;
      border-radius: 0.25rem;
      border: 1px solid var(--app-booked-swatch);
      &--free { background: var(--p-content-background); }
      &--booked { background: var(--app-booked-swatch); }
      &--own { background: var(--app-own-bg); border-color: var(--p-primary-color); }
    }
  `,
})
export class CalendarLegend {}
