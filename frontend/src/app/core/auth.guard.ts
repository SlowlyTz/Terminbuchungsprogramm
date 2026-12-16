import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from './auth.service';
import { safeReturnUrl } from './return-url';

/**
 * Keeps signed-out visitors on the login page. When the server cannot be reached the route
 * opens anyway: the shell then shows its error page and the address is kept for the retry.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if ((await auth.resolve()) !== 'signed-out') return true;
  const weiter = safeReturnUrl(state.url);
  return router.createUrlTree(['/anmelden'], { queryParams: weiter === '/' ? {} : { weiter } });
};

/** Guards the administration area against users without admin rights. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if ((await auth.resolve()) === 'unreachable' || auth.isAdmin()) return true;
  return router.createUrlTree(['/']);
};

/** Login page: whoever is signed in already goes straight on. */
export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if ((await auth.resolve()) !== 'signed-in') return true;
  return router.parseUrl(safeReturnUrl(route.queryParamMap.get('weiter')));
};
