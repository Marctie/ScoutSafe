import { Injectable, inject, signal } from '@angular/core';
import { SITO, VERSIONE } from '../versione';
import { DispositivoService } from './dispositivo.service';

/** La rete non c'e' (o non risponde): si riprova piu' tardi. */
export class ErroreRete extends Error {
  constructor() { super('Nessuna connessione. Riprova quando torna la rete.'); }
}
/** Il servizio ha risposto di no. */
export class ErroreServizio extends Error {
  constructor(readonly stato: number, readonly codice: string, messaggio: string) { super(messaggio); }
  get temporaneo(): boolean { return this.stato === 429 || this.stato >= 500; }
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private dispositivo = inject(DispositivoService);
  /** Vuoto quando l'app e' servita dallo stesso Worker; assoluto dal vecchio sito e dall'app Android. */
  readonly base = this.dispositivo.nativa || location.hostname.endsWith('github.io') ? SITO : '';
  token: string | null = null;
  /** Chi usa adesso il telefono: separa i dati salvati di persone diverse. */
  uid: string | null = null;
  readonly online = signal(navigator.onLine);
  private caduta = 0;
  /** Richieste al server in questo momento: hanno la precedenza sul salvataggio dell'app. */
  inCorso = 0;
  /** Il server non riconosce piu' questo accesso: l'app continua a funzionare, ma va rifatto per sincronizzare. */
  readonly sessioneScaduta = signal(false);

  constructor() {
    addEventListener('online', () => this.online.set(true));
    addEventListener('offline', () => { this.caduta = performance.now(); this.online.set(false); });
  }

  async chiedi<T>(metodo: 'GET' | 'POST' | 'DELETE', via: string, corpo?: unknown, tempo = 15_000): Promise<T> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), tempo);
    const conToken = this.token, inizio = performance.now();
    this.inCorso++;
    let r: Response, dati: { codice?: string; messaggio?: string };
    try {
      // ngsw-bypass: il service worker non deve trattenere queste richieste mentre scarica l'app
      r = await fetch(`${this.base}/api${via}${via.includes('?') ? '&' : '?'}ngsw-bypass`, {
        method: metodo, signal: ctl.signal, body: corpo === undefined ? undefined : JSON.stringify(corpo),
        headers: {
          'content-type': 'application/json', 'x-dispositivo': this.dispositivo.id, 'x-piattaforma': this.dispositivo.piattaforma, 'x-versione': VERSIONE,
          ...(conToken ? { authorization: `Bearer ${conToken}` } : {}),
        },
      });
      dati = await r.json();
    } catch {
      // anche una pagina di accesso di un Wi-Fi pubblico (HTML al posto di JSON) vale come "niente rete"
      this.online.set(false);
      throw new ErroreRete();
    } finally {
      clearTimeout(timer);
      this.inCorso--;
    }
    // una risposta gia' in viaggio quando e' caduta la rete non vuol dire che la rete ci sia
    if (navigator.onLine || inizio > this.caduta) this.online.set(true);
    if (r.ok) return dati as T;
    // 504 senza codice: e' il service worker che dice "niente rete"
    if (!dati?.codice) throw new ErroreRete();
    if (r.status === 401 && conToken && conToken === this.token) this.sessioneScaduta.set(true);
    throw new ErroreServizio(r.status, dati.codice, dati.messaggio ?? 'Operazione non riuscita.');
  }
}
