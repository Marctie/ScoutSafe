import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { applica, entra, Gruppo, nuovoGruppo, Uscita } from '../uscite/logica';
import { ApiService, ErroreRete, ErroreServizio } from './api.service';
import { AuthService } from './auth.service';
import { TracciamentoService } from './tracciamento.service';
import { UsciteService } from './uscite.service';

const T = Date.now() + 86_400_000;
const uscita: Uscita = { nome: 'Hike', tipo: 'hike', destinazione: { nome: 'Rifugio' }, ritrovo: T, luogoRitrovo: '', rientro: T + 86_400_000, emergenza: { nome: '', telefono: '' }, note: '' };
const io = { uid: 'utente-prova', email: 'a@example.com', nome: 'Anna' };
const copia = <X>(x: X): X => structuredClone(x);
const respiro = (ms = 0) => new Promise(ok => setTimeout(ok, ms));

/** Server finto con le stesse regole di quello vero. */
class Server {
  rete = true;
  errore: ErroreServizio | null = null;
  /** Come il server vero: troppi codici provati = 429. */
  ingressi = 0;
  gruppi = new Map<string, Gruppo>();
  viste: string[] = [];
  token: string | null = 'x';
  readonly base = '';
  sessioneScaduta = signal(false);
  online = signal(true);
  async chiedi(metodo: string, via: string, corpo?: any): Promise<unknown> {
    await respiro();
    if (!this.rete) throw new ErroreRete();
    if (metodo === 'GET') return { uscite: copia([...this.gruppi.values()]) };
    this.viste.push(corpo?.tipo ?? via);
    if (this.errore) { if (this.errore.stato === 401) this.sessioneScaduta.set(true); throw this.errore; }
    if (via === '/uscite') { if (!this.gruppi.has(corpo.id)) this.gruppi.set(corpo.id, { ...nuovoGruppo(corpo.id, corpo.codice, corpo.uscita, io, corpo.at), rev: 1 }); return { gruppo: copia(this.gruppi.get(corpo.id)) }; }
    if (via === '/uscite/entra' && ++this.ingressi > 20) throw new ErroreServizio(429, 'troppi_tentativi', 'Troppi');
    const g = via === '/uscite/entra' ? [...this.gruppi.values()].find(x => x.codice === corpo.codice) : this.gruppi.get(via.split('/')[2]);
    if (!g) throw new ErroreServizio(404, 'uscita_inesistente', 'Non c\'e\'');
    if (via === '/uscite/entra') entra(g, io, Date.now()); else applica(g, corpo, io.uid);
    g.rev = (g.rev ?? 0) + 1;
    return { gruppo: copia(g) };
  }
}

describe('UsciteService', () => {
  let s: Server, u: UsciteService;
  const avvia = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: s }, { provide: AuthService, useValue: { utente: signal(io) } }, { provide: TracciamentoService, useValue: jasmine.createSpyObj('t', ['evento', 'invia', 'errore']) }] });
    u = TestBed.inject(UsciteService);
    TestBed.tick();
  };
  const pulisci = () => localStorage.removeItem('scoutsafe_uscite_' + io.uid);
  const testi = (gid: string) => u.vista(gid)!.messaggi.map(m => m.testo);
  beforeEach(() => { pulisci(); s = new Server(); avvia(); });
  afterEach(() => { s.rete = false; clearTimeout((u as any).riprova); TestBed.resetTestingModule(); pulisci(); });

  it('senza rete si crea, si scrive, si riapre l\'app e poi parte tutto in ordine e una volta sola', async () => {
    s.rete = false;
    const gid = u.crea(uscita);
    u.fai(gid, { tipo: 'messaggio', testo: 'uno' }); u.fai(gid, { tipo: 'messaggio', testo: 'due' });
    expect(u.vista(gid)!.locale).toBeTrue();
    await u.invia();
    clearTimeout((u as any).riprova);
    avvia(); // app chiusa e riaperta
    expect(testi(gid)).toEqual(['uno', 'due']);
    expect(u.vista(gid)!.inAttesa.size).toBe(2);
    s.rete = true;
    await u.invia(); await u.invia();
    expect(s.viste).toEqual(['/uscite', 'messaggio', 'messaggio']);
    expect(u.inCoda()).toBe(0);
    expect(u.vista(gid)!.locale).toBeFalse();
    expect(s.gruppi.get(gid)!.messaggi.length).toBe(2);
  });
  it('risposta persa: l\'azione si rimanda senza doppioni', async () => {
    const gid = u.crea(uscita); await u.invia();
    const vero = s.chiedi.bind(s);
    let prima = true;
    spyOn(s, 'chiedi').and.callFake(async (...a) => { const r = await vero(...a); if (a[0] === 'POST' && prima) { prima = false; throw new ErroreRete(); } return r; });
    u.fai(gid, { tipo: 'messaggio', testo: 'uno' });
    await u.invia(); await u.invia();
    expect(testi(gid)).toEqual(['uno']);
    expect(s.gruppi.get(gid)!.messaggi.length).toBe(1);
  });
  it('un SOS passa davanti alle altre azioni, ma non alla creazione dell\'uscita', async () => {
    s.rete = false;
    const gid = u.crea(uscita);
    u.fai(gid, { tipo: 'messaggio', testo: 'uno' }); u.fai(gid, { tipo: 'sos', testo: 'aiuto' });
    s.rete = true; await u.invia(); await u.invia();
    expect(s.viste).toEqual(['/uscite', 'sos', 'messaggio']);
  });
  it('SOS in un\'uscita appena creata, con azioni di un\'altra in attesa: non si perde ne\' l\'uno ne\' l\'altra', async () => {
    const a = u.crea(uscita); await u.invia();
    s.rete = false; s.viste = [];
    u.fai(a, { tipo: 'messaggio', testo: 'in A' });
    const b = u.crea(uscita);
    u.fai(b, { tipo: 'sos', testo: 'in B' });
    expect(u.vista(b)!.sos.length).toBe(1);
    s.rete = true; await u.invia(); await u.invia();
    expect(s.viste).toEqual(['messaggio', '/uscite', 'sos']);
    expect(s.gruppi.get(b)!.sos.length).toBe(1);
  });
  it('un invito in attesa del capo non blocca SOS e messaggi delle altre uscite', async () => {
    const a = u.crea(uscita); await u.invia();
    u.entraDaInvito({ gid: 'gruppo-altrui', codice: 'ABCD2345', uscita });
    for (let i = 0; i < 25; i++) { u.fai(a, { tipo: 'messaggio', testo: 'm' + i }); await u.invia(); }
    u.fai(a, { tipo: 'sos', testo: 'aiuto' }); await u.invia(); await u.invia();
    expect(s.ingressi).toBeLessThan(5);
    expect(s.gruppi.get(a)!.sos.length).toBe(1);
    expect(u.inCoda()).toBe(1);
  });
  it('della posizione si manda solo l\'ultima', async () => {
    const gid = u.crea(uscita); await u.invia();
    s.rete = false;
    for (const lat of [41, 42, 43]) { u.fai(gid, { tipo: 'posizione', lat, lng: 13, precisione: 5 }); await respiro(2); }
    s.rete = true; s.viste = []; await u.invia(); await u.invia();
    expect(s.viste).toEqual(['posizione']);
    expect(s.gruppi.get(gid)!.posizioni[io.uid].lat).toBe(43);
  });
  it('una risposta vecchia arrivata tardi non cancella i messaggi nuovi', async () => {
    const gid = u.crea(uscita); await u.invia();
    const vecchio = copia([...s.gruppi.values()]);
    u.fai(gid, { tipo: 'messaggio', testo: 'nuovo' }); await u.invia();
    spyOn(s, 'chiedi').and.resolveTo({ uscite: vecchio });
    await u.sincronizza();
    expect(testi(gid)).toEqual(['nuovo']);
  });
  it('messaggi dal QR: niente doppioni, nemmeno quando arrivano dal server', async () => {
    const gid = u.crea(uscita); await u.invia();
    const m = { id: 'messaggio-qr', uid: 'altro', nome: 'Bea', testo: 'dal bosco', alle: Date.now() };
    expect([u.aggiungiDaQr(gid, [m]), u.aggiungiDaQr(gid, [m])]).toEqual([1, 0]);
    expect(u.vista(gid)!.viaQr.has(m.id)).toBeTrue();
    const g = s.gruppi.get(gid)!; g.messaggi.push(m); g.rev = 9;
    await u.sincronizza();
    expect(testi(gid)).toEqual(['dal bosco']);
    expect(u.vista(gid)!.viaQr.size).toBe(0);
  });
  it('invito letto prima che l\'uscita sia sul server: aspetta, poi entra', async () => {
    const gid = 'gruppo-altrui';
    u.entraDaInvito({ gid, codice: 'ABCD2345', uscita });
    u.fai(gid, { tipo: 'messaggio', testo: 'ci sono' });
    await u.invia(); await u.invia();
    expect(u.inCoda()).toBe(2);
    expect(testi(gid)).toEqual(['ci sono']);
    s.gruppi.set(gid, { ...nuovoGruppo(gid, 'ABCD2345', uscita, { uid: 'capo-vero', nome: 'Capo' }, Date.now()), rev: 1 });
    await u.invia(); await u.invia();
    expect(u.inCoda()).toBe(0);
    expect(s.gruppi.get(gid)!.messaggi.length).toBe(1);
  });
  it('404: l\'uscita sparisce e lo si dice', async () => {
    const gid = u.crea(uscita); await u.invia();
    s.gruppi.clear(); u.fai(gid, { tipo: 'messaggio', testo: 'x' }); await u.invia();
    expect(u.vista(gid)).toBeUndefined();
    expect(u.avviso()).toContain('Non c');
  });
  it('422: si scarta solo l\'azione rifiutata', async () => {
    const gid = u.crea(uscita); await u.invia();
    s.errore = new ErroreServizio(422, 'non_permesso', 'Solo un capo'); u.fai(gid, { tipo: 'messaggio', testo: 'x' }); await u.invia();
    expect(u.inCoda()).toBe(0);
    expect(u.vista(gid)).toBeDefined();
    expect(u.avviso()).toBe('Solo un capo');
  });
  for (const stato of [503, 429, 401]) it(`${stato}: niente va perso`, async () => {
    const gid = u.crea(uscita); await u.invia();
    s.errore = new ErroreServizio(stato, 'x', 'riprova'); u.fai(gid, { tipo: 'messaggio', testo: 'x' }); await u.invia();
    expect(u.inCoda()).toBe(1);
    expect(testi(gid)).toEqual(['x']);
    s.errore = null; s.sessioneScaduta.set(false); await u.invia();
    expect(s.gruppi.get(gid)!.messaggi.length).toBe(1);
  });
  it('le azioni vietate si rifiutano subito, senza metterle in coda', async () => {
    const gid = u.crea(uscita); await u.invia();
    expect(() => u.fai(gid, { tipo: 'messaggio', testo: '  ' })).toThrowError();
    expect(() => u.fai('non-esiste', { tipo: 'appello' })).toThrowError();
    expect(u.inCoda()).toBe(0);
  });
});
