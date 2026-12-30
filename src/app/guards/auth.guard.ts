import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { scrivi } from '../services/memoria';

/** Serve un account. Chi arriva da un invito viene riportato li' dopo la registrazione. */
export const authGuard: CanActivateFn = (_r, stato) => {
  if (inject(AuthService).currentUser) return true;
  if (stato.url.startsWith('/invito')) scrivi('scoutsafe_dopo_accesso', stato.url);
  return inject(Router).createUrlTree([stato.url.startsWith('/invito') ? '/auth/registrati' : '/auth/login']);
};
