import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';

import { AuthService } from './auth.service';
import { Session } from './session';

/** These answer 401 in normal operation and are handled where they are called. */
const OWN_HANDLING = /\/auth\/(login|logout|me)$/;

/** A 401 means the session has ended: clear everything and go to the login page. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (OWN_HANDLING.test(req.url)) return next(req);

  const auth = inject(AuthService);
  const session = inject(Session);
  const epoch = session.epoch;
  return next(req).pipe(
    tap({
      error: (e: unknown) => {
        // Parallel requests fail together; only the first one ends the session.
        if (e instanceof HttpErrorResponse && e.status === 401 && epoch === session.epoch) auth.expire();
      },
    }),
  );
};
