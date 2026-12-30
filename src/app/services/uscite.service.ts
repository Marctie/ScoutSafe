import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { applica, Azione, entra, Gruppo, Messaggio, nuovoCodice, nuovoGruppo, Uscita } from '../uscite/logica';
import { ApiService, ErroreRete, ErroreServizio } from './api.service';
import { AuthService, LocalUser } from './auth.service';
import { leggi, nuovoId, scrivi, togli } from './memoria';
import { TracciamentoService } from './tracciamento.service';

type InCoda = { gid: string; dal: number } & (
  | { cosa: 'crea'; codice: string; uscita: Uscita }
  | { cosa: 'entra'; codice: string; uscita: Uscita }
  | { cosa: 'azione'; azione: Azione }
);
interface Archivio { server: Record<string, Gruppo>; coda: InCoda[]; qr: Record<string, Messaggio[]>; letti: Record<string, number> }
export interface Vista extends Gruppo { inAttesa: Set<string>; viaQr: Set<string>; nonLetti: number; locale: boolean }
/** `Omit` che mantiene separati i tipi di azione. */
type Nuova = Azione extends infer A ? (A extends Azione ? Omit<A, 'id' | 'at'> : never) : never;

const vuoto = (): Archivio => ({ server: {}, coda: [], qr: {}, letti: {} });
const chiave = (uid: string) => `scoutsafe_uscite_${uid}`;
const piuNuovo = (mio: Gruppo | undefined, suo: Gruppo) => !!mio && (mio.rev ?? 0) > (suo.rev ?? 0);
const TRE_GIORNI = 3 * 86_400_000;

/**
 * Uscite di gruppo che funzionano anche senza rete: ogni azione si vede subito, finisce in una coda salvata sul telefono
 * e parte da sola quando torna la connessione. Il server riapplica le stesse regole e il suo risultato fa fede.
 */
@Injectable({ providedIn: 'root' })
export class UsciteService {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private tracciamento = inject(TracciamentoService);
  private readonly dati = signal<Archivio>(vuoto());
  /** Messaggi per l'utente su azioni rifiutate dal server. */
  readonly avviso = signal<string | null>(null);
  readonly inCoda = computed(() => this.dati().coda.length);
  readonly tutte = computed<Vista[]>(() => this.calcola(this.dati(), this.auth.utente()));
  readonly nonLetti = computed(() => this.tutte().reduce((n, v) => n + v.nonLetti, 0));
  private inviando: Promise<void> | null = null;
  private riprova?: ReturnType<typeof setTimeout>;
  private attesa = 5000;

  constructor() {
    effect(() => {
      const u = this.auth.utente();
      this.dati.set(u ? { ...vuoto(), ...leggi<Partial<Archivio>>(chiave(u.uid), {}) } : vuoto());
      if (u) queueMicrotask(() => void this.sincronizza());
    });
    addEventListener('online', () => { this.ingressi.clear(); void this.sincronizza(); if (!this.ws) this.regolaDiretta(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.sincronizza();
      this.regolaDiretta();
    });
  }

  vista(gid: string): Vista | undefined { return this.tutte().find(v => v.id === gid); }

  private calcola(d: Archivio, io: LocalUser | null): Vista[] {
    if (!io) return [];
    const gruppi = new Map<string, Gruppo>(Object.entries(d.server).map(([k, g]) => [k, structuredClone(g)]));
    const attese = new Map<string, Set<string>>();
    for (const c of d.coda) {
      try {
        if (c.cosa === 'crea') { if (!gruppi.has(c.gid)) gruppi.set(c.gid, nuovoGruppo(c.gid, c.codice, c.uscita, io, c.dal)); continue; }
        if (c.cosa === 'entra') {
          if (gruppi.has(c.gid)) continue;
          const g = nuovoGruppo(c.gid, c.codice, c.uscita, { uid: 'capo', nome: 'Capo' }, c.dal);
          entra(g, io, c.dal);
          gruppi.set(c.gid, g);
          continue;
        }
        const g = gruppi.get(c.gid);
        if (!g) continue;
        applica(g, c.azione, io.uid);
        attese.set(c.gid, (attese.get(c.gid) ?? new Set()).add(c.azione.id));
      } catch { /* lo dira' il server */ }
    }
    return [...gruppi.values()].filter(g => g.membri.some(m => m.uid === io.uid)).map(g => {
      const noti = new Set(g.messaggi.map(m => m.id));
      const qr = (d.qr[g.id] ?? []).filter(m => !noti.has(m.id));
      const messaggi = qr.length ? [...g.messaggi, ...qr].sort((a, b) => a.alle - b.alle) : g.messaggi;
      const letto = d.letti[g.id] ?? 0;
      return { ...g, messaggi, viaQr: new Set(qr.map(m => m.id)), inAttesa: attese.get(g.id) ?? new Set<string>(), locale: !d.server[g.id], nonLetti: messaggi.filter(m => m.uid !== io.uid && m.alle > letto).length };
    }).sort((a, b) => Number(!!a.rientrati) - Number(!!b.rientrati) || a.uscita.ritrovo - b.uscita.ritrovo);
  }

  private cambia(f: (d: Archivio) => Archivio): void {
    const u = this.auth.utente();
    if (!u) return;
    this.dati.update(f);
    if (!scrivi(chiave(u.uid), this.dati())) this.avviso.set('Memoria del telefono piena: libera spazio per non perdere i messaggi.');
  }

  // ── azioni ──
  crea(uscita: Uscita): string {
    const gid = nuovoId(), codice = nuovoCodice(), dal = Date.now();
    nuovoGruppo(gid, codice, uscita, this.auth.utente()!, dal); // verifica i dati prima di metterli in coda
    this.cambia(d => ({ ...d, coda: [...d.coda, { cosa: 'crea', gid, codice, uscita, dal }] }));
    void this.invia();
    return gid;
  }
  /** Lancia un errore leggibile se le regole non lo permettono. */
  fai(gid: string, nuova: Nuova): Azione {
    const io = this.auth.utente()!;
    const v = this.vista(gid);
    if (!v) throw new Error('Uscita non trovata');
    const azione = { ...nuova, id: nuovoId(), at: Date.now() } as Azione;
    applica(structuredClone({ ...v, inAttesa: undefined, viaQr: undefined }) as unknown as Gruppo, azione, io.uid);
    this.cambia(d => {
      // della posizione conta solo l'ultima
      const coda = d.coda.filter(c => !(azione.tipo === 'posizione' && c.gid === gid && c.cosa === 'azione' && c.azione.tipo === 'posizione'));
      return { ...d, coda: [...coda, { cosa: 'azione', gid, azione, dal: azione.at }] };
    });
    void this.invia();
    return azione;
  }
  async entraConCodice(codice: string): Promise<string> {
    const { gruppo } = await this.api.chiedi<{ gruppo: Gruppo }>('POST', '/uscite/entra', { codice });
    this.metti(gruppo);
    return gruppo.id;
  }
  /** Invito letto dal QR: si entra subito, anche senza rete; il server lo sapra' dopo. */
  entraDaInvito(i: { gid: string; codice: string; uscita: Uscita }): void {
    if (this.vista(i.gid)) return;
    this.cambia(d => ({ ...d, coda: [...d.coda, { cosa: 'entra', ...i, dal: Date.now() }] }));
    this.tracciamento.evento('uscita_qr_letta');
    void this.invia();
  }
  segnaLetti(gid: string): void {
    if (this.vista(gid)?.nonLetti) this.cambia(d => ({ ...d, letti: { ...d.letti, [gid]: Date.now() } }));
  }
  /** Messaggi passati da un telefono all'altro con il QR. Restano su questo telefono: al server li manda chi li ha scritti. */
  aggiungiDaQr(gid: string, messaggi: Messaggio[]): number {
    const noti = new Set(this.vista(gid)?.messaggi.map(m => m.id));
    const nuovi = messaggi.filter(m => !noti.has(m.id));
    if (nuovi.length) this.cambia(d => ({ ...d, qr: { ...d.qr, [gid]: [...(d.qr[gid] ?? []), ...nuovi].slice(-100) } }));
    return nuovi.length;
  }
  dimentica(uid: string): void { togli(chiave(uid)); }

  // ── sincronizzazione ──
  private metti(g: Gruppo): void {
    this.cambia(d => {
      if (piuNuovo(d.server[g.id], g)) return d;
      const noti = new Set(g.messaggi.map(m => m.id));
      return { ...d, server: { ...d.server, [g.id]: g }, qr: { ...d.qr, [g.id]: (d.qr[g.id] ?? []).filter(m => !noti.has(m.id)) } };
    });
  }
  private lascia(gid: string): void {
    this.cambia(d => {
      const { [gid]: _, ...server } = d.server;
      const { [gid]: __, ...qr } = d.qr;
      return { ...d, server, qr, coda: d.coda.filter(c => c.gid !== gid) };
    });
  }
  async sincronizza(): Promise<void> {
    if (!this.api.token || this.api.sessioneScaduta()) return;
    await this.invia();
    void this.tracciamento.invia();
    const uid = this.auth.utente()?.uid;
    try {
      const { uscite } = await this.api.chiedi<{ uscite: Gruppo[] }>('GET', '/uscite');
      if (uid === this.auth.utente()?.uid) this.cambia(d => ({ ...d, server: Object.fromEntries(uscite.map(g => [g.id, piuNuovo(d.server[g.id], g) ? d.server[g.id] : g])) }));
    } catch { /* restano i dati salvati */ }
  }
  invia(): Promise<void> { return (this.inviando ??= this.svuota().finally(() => { this.inviando = null; if (this.dati().coda.length) this.ritenta(); })); }
  private ritenta(): void {
    clearTimeout(this.riprova);
    this.riprova = setTimeout(() => void this.invia(), this.attesa);
    this.attesa = Math.min(this.attesa * 2, 120_000);
  }
  private ingressi = new Map<string, { volte: number; alle: number }>();
  /** Prima gli SOS, poi in ordine. Le azioni di un'uscita aspettano che sia stata creata (o che ci si sia entrati). */
  private prossima(saltate: Set<string>): InCoda | undefined {
    const coda = this.dati().coda.filter(c => !saltate.has(c.gid));
    const pronta = (c: InCoda) => c.cosa !== 'azione' || !coda.some(x => x.gid === c.gid && x.cosa !== 'azione');
    const c = coda.find(x => x.cosa === 'azione' && x.azione.tipo === 'sos' && pronta(x)) ?? coda.find(pronta);
    if (c?.cosa !== 'entra') return c;
    // chi ha creato l'uscita puo' restare senza rete a lungo: si bussa ogni tanto, senza finire nel limite dei tentativi
    const p = this.ingressi.get(c.gid) ?? { volte: 0, alle: 0 };
    if (p.volte >= 3 && Date.now() - p.alle < 45_000) { saltate.add(c.gid); return this.prossima(saltate); }
    this.ingressi.set(c.gid, { volte: p.volte + 1, alle: Date.now() });
    return c;
  }
  private async svuota(): Promise<void> {
    const saltate = new Set<string>();
    let arretrate = 0;
    for (;;) {
      if (!this.api.token || this.api.sessioneScaduta()) break;
      const c = this.prossima(saltate);
      if (!c) break;
      const via = () => this.cambia(d => ({ ...d, coda: d.coda.filter(x => x !== c) }));
      try {
        const { gruppo } = c.cosa === 'crea' ? await this.api.chiedi<{ gruppo: Gruppo | null }>('POST', '/uscite', { id: c.gid, codice: c.codice, uscita: c.uscita, at: c.dal })
          : c.cosa === 'entra' ? await this.api.chiedi<{ gruppo: Gruppo | null }>('POST', '/uscite/entra', { codice: c.codice })
            : await this.api.chiedi<{ gruppo: Gruppo | null }>('POST', `/uscite/${c.gid}`, c.azione);
        if (gruppo) this.metti(gruppo);
        via();
        if (!gruppo) this.lascia(c.gid);
        this.attesa = 5000;
        if (Date.now() - c.dal > 20_000) arretrate++;
      } catch (e) {
        if (e instanceof ErroreRete || (e instanceof ErroreServizio && e.stato === 401)) break;
        if (!(e instanceof ErroreServizio)) throw e;
        if (e.temporaneo) { saltate.add(c.gid); continue; } // il problema di un'uscita non ferma le altre
        // invito letto dal QR prima che il capo abbia avuto rete: si aspetta, l'uscita arrivera'
        if (c.cosa === 'entra' && e.stato === 404 && Date.now() - c.dal < TRE_GIORNI) { saltate.add(c.gid); continue; }
        if (e.stato === 404 || c.cosa !== 'azione') this.lascia(c.gid); else via();
        this.avviso.set(e.message);
      }
    }
    if (arretrate) this.tracciamento.evento('sincronizzato', { azioni: arretrate });
  }

  // ── tempo reale: solo con l'uscita aperta davanti ──
  private aperta: string | null = null;
  private ws: WebSocket | null = null;
  private battito?: ReturnType<typeof setInterval>;
  private ricollega?: ReturnType<typeof setTimeout>;
  private pausa = 3000;
  segui(gid: string | null): void { this.aperta = gid; this.pausa = 3000; this.regolaDiretta(); }
  private regolaDiretta(): void {
    clearTimeout(this.ricollega);
    clearInterval(this.battito);
    const prima = this.ws;
    this.ws = null;
    prima?.close();
    const gid = this.aperta;
    if (!gid || document.visibilityState !== 'visible' || !this.api.token || this.api.sessioneScaduta()) return;
    const riprova = () => { clearTimeout(this.ricollega); this.ricollega = setTimeout(() => this.regolaDiretta(), this.pausa); this.pausa = Math.min(this.pausa * 1.6, 60_000); };
    if (!this.dati().server[gid]) return riprova(); // non ancora arrivata al server
    const base = (this.api.base || location.origin).replace(/^http/, 'ws');
    let ws: WebSocket;
    try { ws = new WebSocket(`${base}/api/uscite/${gid}/live`, ['scoutsafe', this.api.token]); } catch { return riprova(); }
    this.ws = ws;
    let vivo = Date.now();
    ws.onopen = () => {
      ws.send('ping');
      this.battito = setInterval(() => { if (Date.now() - vivo > 50_000) ws.close(); else if (ws.readyState === 1) ws.send('ping'); }, 20_000);
      void this.invia();
    };
    ws.onmessage = e => {
      vivo = Date.now();
      this.pausa = 3000;
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data) as { gruppo?: Gruppo; stato?: Omit<Gruppo, 'messaggi'>; messaggio?: Messaggio };
      if (m.gruppo) return this.metti(m.gruppo);
      const ora = this.dati().server[gid];
      if (!m.stato || !ora) return;
      const nuovo = m.messaggio && !ora.messaggi.some(x => x.id === m.messaggio!.id) ? [...ora.messaggi, m.messaggio].sort((a, b) => a.alle - b.alle).slice(-300) : ora.messaggi;
      this.metti({ ...m.stato, messaggi: nuovo });
    };
    ws.onclose = e => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.battito);
      if (e.code === 4403) { this.avviso.set('Non fai più parte di questa uscita.'); this.lascia(gid); }
      else { if (e.code === 4401) void this.sincronizza(); riprova(); } // 4401: password cambiata altrove, la sincronizzazione lo dira'
    };
  }
}
