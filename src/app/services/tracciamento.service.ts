import { ErrorHandler, Injectable, inject } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { ApiService } from './api.service';
import { leggi, nuovoId, scrivi } from './memoria';

interface Evento { id: string; tipo: 'event' | 'error'; nome: string; alle: number; dettagli: Record<string, string | number | boolean>; uid?: string | null }
const CHIAVE = 'scoutsafe_eventi';
const RICARICATA = 'scoutsafe_ricaricata';

/**
 * Registra che cosa viene usato nell'app (mai testi, luoghi o nomi) e gli errori. Senza rete gli eventi restano in coda.
 * Non deve mai disturbare chi usa l'app: qualunque problema qui viene ignorato.
 */
@Injectable({ providedIn: 'root' })
export class TracciamentoService {
  private api = inject(ApiService);
  private sw = inject(SwUpdate, { optional: true });
  private coda = leggi<Evento[]>(CHIAVE, []);
  private inCorso = false;
  private ricaricando = false;
  private timer?: ReturnType<typeof setTimeout>;
  private errori = new Map<string, number>();

  evento(nome: string, dettagli: Evento['dettagli'] = {}): void { this.aggiungi({ id: nuovoId(), tipo: 'event', nome, alle: Date.now(), dettagli }); }

  /** `verso`: la pagina che si stava aprendo, da riaprire dopo l'eventuale ricarica. */
  errore(e: unknown, verso?: string): void {
    const x = (e as { rejection?: unknown })?.rejection ?? e;
    const msg = (x instanceof Error ? `${x.name}: ${x.message}` : String((x as { message?: unknown })?.message ?? x)).slice(0, 300);
    if (/ResizeObserver loop|ErroreRete|Nessuna connessione/.test(msg)) return;
    if (/ChunkLoadError|Loading (CSS )?chunk|module script failed/.test(msg) && this.recupera(verso)) return;
    if (Date.now() - (this.errori.get(msg) ?? 0) < 60_000) return; // un errore a ripetizione conta una volta al minuto
    this.errori.set(msg, Date.now());
    const stack = x instanceof Error ? (x.stack ?? '').split('\n').slice(1, 5).join('\n').slice(0, 600) : '';
    this.aggiungi({ id: nuovoId(), tipo: 'error', nome: 'errore_js', alle: Date.now(), dettagli: { msg, stack, page: location.hash.replace(/[\w-]{20,}/g, ':id').replace(/invito\/.*/, 'invito').slice(0, 80), os: navigator.userAgent.slice(0, 160), online: navigator.onLine } });
  }

  /**
   * Un pezzo dell'app che sul sito non c'e' piu': la pagina era aperta mentre si pubblicava una versione nuova.
   * Si prende la versione nuova e si ricarica, una volta ogni 5 minuti al massimo; se non basta l'errore viene registrato.
   */
  private recupera(verso?: string): boolean {
    if (this.ricaricando) return true;
    if (!navigator.onLine) return false;
    try {
      if (Date.now() - Number(sessionStorage.getItem(RICARICATA) ?? 0) < 300_000) return false;
      sessionStorage.setItem(RICARICATA, String(Date.now()));
    } catch { return false; }
    this.ricaricando = true;
    const aggiorna = this.sw?.isEnabled && navigator.serviceWorker.controller ? this.sw.checkForUpdate().catch(() => false) : Promise.resolve(false);
    void Promise.race([aggiorna, new Promise(ok => setTimeout(ok, 20_000))]).then(() => { if (verso) location.hash = '#' + verso; this.ricarica(); });
    return true;
  }
  protected ricarica(): void { location.reload(); }

  private aggiungi(e: Evento): void {
    this.coda = [...this.coda, { ...e, uid: this.api.uid }].slice(-300);
    scrivi(CHIAVE, this.coda);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.invia(), 1500);
  }

  async invia(): Promise<void> {
    if (this.inCorso || !this.coda.length || !navigator.onLine) return;
    this.inCorso = true;
    try {
      for (;;) {
        // telefono condiviso: gli eventi di un'altra persona aspettano che sia lei a rientrare
        const gruppo = this.coda.filter(e => !e.uid || e.uid === this.api.uid).slice(0, 50);
        if (!gruppo.length) break;
        await this.api.chiedi('POST', '/eventi', { eventi: gruppo.map(({ uid: _, ...e }) => e) });
        const fatti = new Set(gruppo.map(e => e.id));
        this.coda = this.coda.filter(e => !fatti.has(e.id));
        scrivi(CHIAVE, this.coda);
      }
    } catch { /* restano in coda */ } finally {
      this.inCorso = false;
    }
  }
}

@Injectable()
export class GestoreErrori implements ErrorHandler {
  private tracciamento = inject(TracciamentoService);
  handleError(e: unknown): void {
    console.error(e);
    this.tracciamento.errore(e);
  }
}
