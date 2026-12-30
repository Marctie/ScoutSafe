import { Router } from '@angular/router';
import { leggi, togli } from '../../services/memoria';

/** Dove andare dopo l'accesso: all'invito da cui si era partiti, altrimenti alle uscite. */
export async function dopoAccesso(router: Router): Promise<void> {
  const url = leggi<string | null>('scoutsafe_dopo_accesso', null);
  togli('scoutsafe_dopo_accesso');
  await router.navigateByUrl(url?.startsWith('/invito/') ? url : '/tabs/uscite', { replaceUrl: true });
}
