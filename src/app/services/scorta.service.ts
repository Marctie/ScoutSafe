import { Injectable, computed, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { ApiService } from './api.service';

/**
 * Porta subito sul telefono tutte le parti dell'app. Il service worker di Angular lo fa un file alla volta e in rete lenta
 * ci mette piu' di mezzo minuto: chi apre l'app e poi entra nel bosco resterebbe con pezzi mancanti.
 */
@Injectable({ providedIn: 'root' })
export class ScortaService {
  private sw = inject(SwUpdate);
  private api = inject(ApiService);
  /** Quota salvata, da 0 a 1. */
  readonly quota = signal(0);
  readonly pronta = computed(() => this.quota() === 1);
  readonly serve = this.sw.isEnabled;
  /** La pagina aperta e' di una versione precedente a quella salvata (alla prima visita il service worker non lo segnala). */
  readonly superata = signal(false);
  private inCorso = false;
  private tentativi = 0;

  constructor() {
    if (!this.serve) return;
    addEventListener('online', () => void this.prepara());
    void this.prepara();
  }

  async prepara(): Promise<void> {
    if (this.inCorso || this.pronta()) return;
    this.inCorso = true;
    try {
      await navigator.serviceWorker.ready;
      // elenco nuovo ma service worker ancora vecchio: succede a chi ha l'app aperta mentre se ne pubblica un'altra versione
      if (this.tentativi) await this.sw.checkForUpdate().catch(() => false);
      if (!navigator.serviceWorker.controller) await new Promise(ok => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
      const file = await this.elenco();
      const manca = async (u: string) => !(await caches.match(u));
      let fatti = 0;
      const coda = [...file];
      await Promise.all(Array.from({ length: 8 }, async () => {
        for (let u = coda.shift(); u; u = coda.shift()) {
          for (let i = 0; this.api.inCorso > 0 && i < 100; i++) await new Promise(ok => setTimeout(ok, 100));
          if (await manca(u)) await fetch(u).then(r => r.arrayBuffer()).catch(() => undefined);
          this.quota.set(Math.min(0.99, ++fatti / file.length));
        }
      }));
      const mancano = (await Promise.all(file.map(manca))).filter(Boolean).length;
      this.quota.set(mancano ? Math.min(0.99, 1 - mancano / file.length) : 1);
      const avvio = Array.from(document.scripts).map(s => new URL(s.src || '.', document.baseURI).pathname).find(u => /\/runtime\.\w+\.js$/.test(u));
      if (!mancano && avvio && !file.includes(avvio)) this.superata.set(true);
    } catch { /* si riprova al ritorno della rete o al prossimo avvio */ } finally {
      this.inCorso = false;
      if (!this.pronta() && navigator.onLine && this.tentativi < 10) setTimeout(() => void this.prepara(), 3000 * ++this.tentativi);
    }
  }
  private async elenco(): Promise<string[]> {
    // con la rete l'elenco vero; senza, quello dell'ultima volta
    const chiave = 'scoutsafe_scorta';
    try {
      const m = (await (await fetch('ngsw.json?ngsw-bypass', { cache: 'no-store' })).json()) as { assetGroups: { name: string; urls: string[] }[] };
      const urls = m.assetGroups.find(g => g.name === 'app')!.urls;
      localStorage.setItem(chiave, JSON.stringify(urls));
      return urls;
    } catch (e) {
      const salvato = localStorage.getItem(chiave);
      if (!salvato) throw e;
      return JSON.parse(salvato) as string[];
    }
  }
}
