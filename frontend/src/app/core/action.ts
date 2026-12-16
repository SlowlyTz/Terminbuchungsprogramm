import { signal } from '@angular/core';

import { ApiError, toApiError } from './api-error';

export type ActionResult<T> = { ok: true; value: T } | { ok: false; error: ApiError | null };

/** One button that talks to the server: pending state, error text and no double submits. */
export class Action {
  private readonly _busy = signal(false);
  readonly busy = this._busy.asReadonly();
  readonly error = signal<string | null>(null);

  async run<T>(call: () => Promise<T>): Promise<ActionResult<T>> {
    if (this._busy()) return { ok: false, error: null };
    this._busy.set(true);
    this.error.set(null);
    try {
      return { ok: true, value: await call() };
    } catch (e) {
      const error = toApiError(e);
      this.error.set(error.message);
      return { ok: false, error };
    } finally {
      this._busy.set(false);
    }
  }
}
