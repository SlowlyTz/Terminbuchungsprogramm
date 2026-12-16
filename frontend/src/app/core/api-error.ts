import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

const UNREACHABLE_TEXT = 'Der Server ist nicht erreichbar. Bitte Verbindung prüfen und erneut versuchen.';
const TIMEOUT_TEXT = 'Der Server antwortet nicht. Bitte prüfen Sie, ob Ihre Eingabe übernommen wurde.';
const UNKNOWN_TEXT = 'Das hat nicht geklappt. Bitte versuchen Sie es erneut.';

/** Every failed request ends up as this; `message` is German and can be shown as it is. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    /** Additional fields of the error object, e.g. `conflict` or `remainingAttempts`. */
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** No usable answer: server down, network gone or no reply in time. */
  get offline(): boolean {
    return this.code === 'UNREACHABLE' || this.code === 'TIMEOUT';
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof TimeoutError) return new ApiError('TIMEOUT', TIMEOUT_TEXT);
  if (!(err instanceof HttpErrorResponse)) return new ApiError('UNKNOWN', UNKNOWN_TEXT);

  const body: unknown = err.error?.error;
  if (body && typeof body === 'object') {
    const { code, message, ...extra } = body as Record<string, unknown>;
    if (typeof message === 'string' && message) {
      return new ApiError(typeof code === 'string' ? code : 'UNKNOWN', message, err.status, extra);
    }
  }
  // A proxy in front of a stopped backend answers with its own 5xx page.
  if (err.status === 0 || err.status >= 500) return new ApiError('UNREACHABLE', UNREACHABLE_TEXT, err.status);
  return new ApiError('UNKNOWN', UNKNOWN_TEXT, err.status);
}
