import { Injectable, signal } from '@angular/core';

import { User } from './models';

/**
 * Who is signed in, and the one place that knows when that ends. Services holding
 * data register a reset, so nothing of one person is left for the next.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly _user = signal<User | null>(null);
  private readonly resets: (() => void)[] = [];
  private _epoch = 0;

  readonly user = this._user.asReadonly();

  /** Changes whenever a session ends; answers to requests from an earlier one are dropped. */
  get epoch(): number {
    return this._epoch;
  }

  onReset(reset: () => void): void {
    this.resets.push(reset);
  }

  open(user: User): void {
    this._user.set(user);
  }

  clear(): void {
    this._epoch++;
    this._user.set(null);
    this.resets.forEach((reset) => reset());
  }

  /** Waits for the request and applies its result only if the same session is still running. */
  async apply<T>(request: Promise<T>, apply: (value: T) => void): Promise<T> {
    const epoch = this._epoch;
    const value = await request;
    if (epoch === this._epoch) apply(value);
    return value;
  }
}
