import { Injectable, signal } from '@angular/core';

const TICK_MS = 15_000;

/** The current time as a signal, so "past" and "running" stay right while a page is open. */
@Injectable({ providedIn: 'root' })
export class Clock {
  private readonly _now = signal(new Date());
  readonly now = this._now.asReadonly();

  constructor() {
    setInterval(() => this._now.set(new Date()), TICK_MS);
  }
}
