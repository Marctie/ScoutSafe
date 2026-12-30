import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { leggi, scrivi, togli } from './memoria';
import { SessionService } from './session.service';

export interface LocalUser { uid: string; email: string; nome: string }
interface Accesso { token: string; utente: LocalUser; codiceRecupero?: string }
const CHIAVE = 'scoutsafe_accesso';

/** Account veri, sul server. L'accesso resta salvato sul telefono: una volta entrati l'app si apre anche senza rete. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private sessioni = inject(SessionService);
  readonly utente = signal<LocalUser | null>(null);
  get currentUser(): LocalUser | null { return this.utente(); }

  constructor() {
    togli('scoutsafe_user'); // accesso della versione 1, senza account veri
    const salvato = leggi<Accesso | null>(CHIAVE, null);
    if (salvato?.token && salvato.utente?.uid) {
      this.api.token = salvato.token;
      this.api.uid = salvato.utente.uid;
      this.utente.set(salvato.utente);
    }
  }

  private entra(a: Accesso): Accesso {
    this.api.token = a.token;
    this.api.uid = a.utente.uid;
    this.api.sessioneScaduta.set(false);
    scrivi(CHIAVE, { token: a.token, utente: a.utente });
    this.sessioni.adotta(a.utente.email, a.utente.uid);
    this.utente.set(a.utente);
    return a;
  }
  async registra(d: { email: string; nome: string; password: string; consenso: boolean }) { return this.entra(await this.api.chiedi<Accesso>('POST', '/registrazione', d, 25_000)); }
  async accedi(email: string, password: string) { return this.entra(await this.api.chiedi<Accesso>('POST', '/accesso', { email, password }, 25_000)); }
  async recupera(email: string, codice: string, password: string) { return this.entra(await this.api.chiedi<Accesso>('POST', '/recupero', { email, codice, password }, 25_000)); }
  async cambiaPassword(attuale: string, nuova: string) {
    const { token } = await this.api.chiedi<{ token: string }>('POST', '/password', { attuale, nuova }, 25_000);
    this.entra({ token, utente: { ...this.utente()! } }); // oggetto nuovo: le notifiche si registrano di nuovo
  }
  async nuovoCodice(password: string): Promise<string> { return (await this.api.chiedi<{ codiceRecupero: string }>('POST', '/codice-recupero', { password }, 25_000)).codiceRecupero; }
  async elimina(password: string) { await this.api.chiedi('DELETE', '/account', { password }, 30_000); this.dimentica(); }
  /** Senza rete si esce lo stesso da questo telefono. */
  async esci(endpoint: string | null) {
    await this.api.chiedi('POST', '/uscita-account', { endpoint }, 6000).catch(() => undefined);
    this.dimentica();
  }
  private dimentica(): void {
    this.api.token = null;
    this.api.uid = null;
    this.api.sessioneScaduta.set(false);
    togli(CHIAVE);
    this.utente.set(null);
  }
}
