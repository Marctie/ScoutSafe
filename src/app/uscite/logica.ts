/**
 * Regole delle uscite di gruppo. Funzioni pure, usate IDENTICHE dal telefono (anche senza rete) e dal server:
 * il telefono applica subito l'azione, il server la riapplica quando arriva e il suo risultato fa fede.
 */
export type Ruolo = 'capo' | 'membro';
export type TipoUscita = 'uscita' | 'campo' | 'hike' | 'route' | 'altro';

export interface Luogo { nome: string; lat?: number; lng?: number }
export interface Uscita {
  nome: string;
  tipo: TipoUscita;
  destinazione: Luogo;
  /** Millisecondi UTC. */
  ritrovo: number;
  luogoRitrovo: string;
  rientro: number;
  emergenza: { nome: string; telefono: string };
  note: string;
}
export interface Membro { uid: string; nome: string; ruolo: Ruolo; dal: number }
export interface Voce { id: string; testo: string; chi: string | null }
export interface Appello { id: string; da: string; alle: number; presenti: Record<string, number> }
export interface Sos { id: string; uid: string; alle: number; testo: string; lat?: number; lng?: number; chiuso: number | null }
export interface Posizione { lat: number; lng: number; precisione: number; alle: number }
export interface Messaggio { id: string; uid: string; nome: string; testo: string; alle: number }

export interface Gruppo {
  id: string;
  /** Cresce a ogni modifica sul server: una risposta arrivata in ritardo non deve coprire quella piu' nuova. */
  rev?: number;
  codice: string;
  uscita: Uscita;
  membri: Membro[];
  materiale: Voce[];
  appello: Appello | null;
  sos: Sos[];
  posizioni: Record<string, Posizione>;
  /** Quando il capo ha confermato il rientro di tutti. */
  rientrati: number | null;
  messaggi: Messaggio[];
}

/** `at` = quando e' successo sul telefono (utile se l'azione e' partita senza rete). */
export type Azione = { id: string; at: number } & (
  | { tipo: 'modifica'; uscita: Uscita }
  | { tipo: 'messaggio'; testo: string }
  | { tipo: 'posizione'; lat: number; lng: number; precisione: number }
  | { tipo: 'posizione_tolta' }
  | { tipo: 'appello' }
  | { tipo: 'presente'; appello: string }
  | { tipo: 'sos'; testo: string; lat?: number; lng?: number }
  | { tipo: 'sos_chiuso'; sos: string }
  | { tipo: 'materiale_aggiungi'; testo: string }
  | { tipo: 'materiale_togli'; voce: string }
  | { tipo: 'materiale_prendo'; voce: string; prendo: boolean }
  | { tipo: 'rientrati' }
  | { tipo: 'promuovi'; uid: string }
  | { tipo: 'rimuovi'; uid: string }
  | { tipo: 'esci' }
);
export type TipoAzione = Azione['tipo'];

export class AzioneRifiutata extends Error {}
const no = (msg: string): never => { throw new AzioneRifiutata(msg); };

export const LIMITI = { membri: 80, materiale: 100, messaggi: 300, testo: 1000, voce: 80, nome: 60, note: 2000, sos: 20 } as const;
export const TIPI: Record<TipoUscita, string> = { uscita: 'Uscita', campo: 'Campo', hike: 'Hike', route: 'Route', altro: 'Altro' };
const SOLO_CAPO: ReadonlySet<TipoAzione> = new Set<TipoAzione>(['modifica', 'appello', 'materiale_togli', 'rientrati', 'promuovi', 'rimuovi']);

const testo = (v: unknown, max: number, cosa: string, obbligatorio = true): string => {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : '';
  if (obbligatorio && !s) return no(`${cosa}: campo obbligatorio`);
  return s.length > max ? no(`${cosa}: massimo ${max} caratteri`) : s;
};
const numero = (v: unknown, min: number, max: number, cosa: string): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : no(`${cosa} non valido`);
/** Coordinate: o tutte e due valide, o nessuna. */
function coordinate(o: { lat?: unknown; lng?: unknown }): { lat?: number; lng?: number } {
  if (o.lat == null && o.lng == null) return {};
  return { lat: numero(o.lat, -90, 90, 'Latitudine'), lng: numero(o.lng, -180, 180, 'Longitudine') };
}

export function validaUscita(u: Uscita): Uscita {
  if (!u || typeof u !== 'object') return no('Dati dell\'uscita mancanti');
  const ritrovo = numero(u.ritrovo, 1e12, 5e12, 'Data di ritrovo');
  const rientro = numero(u.rientro, 1e12, 5e12, 'Data di rientro');
  if (rientro <= ritrovo) no('Il rientro deve essere dopo il ritrovo');
  if (rientro - ritrovo > 60 * 86_400_000) no('Un\'uscita puo\' durare al massimo 60 giorni');
  return {
    nome: testo(u.nome, LIMITI.nome, 'Nome'),
    tipo: Object.keys(TIPI).includes(u.tipo) ? u.tipo : 'altro',
    destinazione: { nome: testo(u.destinazione?.nome, 120, 'Destinazione'), ...coordinate(u.destinazione ?? {}) },
    ritrovo, rientro,
    luogoRitrovo: testo(u.luogoRitrovo, 120, 'Luogo di ritrovo', false),
    emergenza: {
      nome: testo(u.emergenza?.nome, 60, 'Contatto', false),
      telefono: testo(u.emergenza?.telefono, 20, 'Telefono', false).replace(/[^\d+]/g, ''),
    },
    note: testo(u.note, LIMITI.note, 'Note', false),
  };
}

export const MATERIALE_BASE = ['Kit di primo soccorso', 'Tenda e picchetti', 'Corde', 'Torce e pile', 'Acqua', 'Cartina e bussola', 'Fornello e gas', 'Telo'];

export function nuovoGruppo(id: string, codice: string, uscita: Uscita, capo: { uid: string; nome: string }, alle: number): Gruppo {
  return {
    id, codice, uscita: validaUscita(uscita),
    membri: [{ uid: capo.uid, nome: capo.nome, ruolo: 'capo', dal: alle }],
    materiale: MATERIALE_BASE.map((t, i) => ({ id: `base-${i}`, testo: t, chi: null })),
    appello: null, sos: [], posizioni: {}, rientrati: null, messaggi: [],
  };
}

/** Cosa e' cambiato: serve al server per decidere notifiche e tracciamento. null = azione gia' vista o senza effetto. */
export type Effetto = { tipo: TipoAzione; messaggio?: Messaggio; sos?: Sos } | null;

/** Applica l'azione modificando `g`. Ripeterla non cambia nulla (il telefono puo' rimandarla se la risposta si perde). */
export function applica(g: Gruppo, a: Azione, uid: string): Effetto {
  const io = g.membri.find((m) => m.uid === uid) ?? no('Non fai parte di questa uscita');
  if (SOLO_CAPO.has(a.tipo) && io.ruolo !== 'capo') no('Solo un capo puo\' farlo');
  switch (a.tipo) {
    case 'modifica':
      g.uscita = validaUscita(a.uscita);
      if (g.rientrati && g.uscita.rientro > a.at) g.rientrati = null;
      break;
    case 'messaggio': {
      if (g.messaggi.some((m) => m.id === a.id)) return null;
      const messaggio = { id: a.id, uid, nome: io.nome, testo: testo(a.testo, LIMITI.testo, 'Messaggio'), alle: a.at };
      g.messaggi = [...g.messaggi, messaggio].sort((x, y) => x.alle - y.alle).slice(-LIMITI.messaggi);
      return { tipo: a.tipo, messaggio };
    }
    case 'posizione': {
      if (g.rientrati) return null; // partita prima del rientro e arrivata dopo: non va conservata
      const c = coordinate(a);
      if (c.lat == null) no('Posizione mancante');
      if ((g.posizioni[uid]?.alle ?? 0) >= a.at) return null; // ne abbiamo gia' una piu' recente
      g.posizioni[uid] = { lat: c.lat!, lng: c.lng!, precisione: Math.round(numero(a.precisione, 0, 1e6, 'Precisione')), alle: a.at };
      break;
    }
    case 'posizione_tolta':
      if (!g.posizioni[uid]) return null;
      delete g.posizioni[uid];
      break;
    case 'appello':
      if (g.appello?.id === a.id || (g.appello?.alle ?? 0) >= a.at) return null;
      g.appello = { id: a.id, da: uid, alle: a.at, presenti: { [uid]: a.at } };
      break;
    case 'presente':
      if (g.appello?.id !== a.appello || g.appello.presenti[uid]) return null; // appello vecchio, o ha gia' risposto
      g.appello.presenti[uid] = a.at;
      break;
    case 'sos': {
      if (g.sos.some((s) => s.id === a.id)) return null;
      const sos: Sos = { id: a.id, uid, alle: a.at, testo: testo(a.testo, 200, 'SOS', false), ...coordinate(a), chiuso: null };
      g.sos = [...g.sos, sos].slice(-LIMITI.sos);
      return { tipo: a.tipo, sos };
    }
    case 'sos_chiuso': {
      const s = g.sos.find((x) => x.id === a.sos);
      if (!s || s.chiuso) return null;
      if (s.uid !== uid && io.ruolo !== 'capo') no('Lo puo\' chiudere chi l\'ha lanciato o un capo');
      s.chiuso = a.at;
      break;
    }
    case 'materiale_aggiungi':
      if (g.materiale.some((v) => v.id === a.id)) return null;
      if (g.materiale.length >= LIMITI.materiale) no('Elenco del materiale pieno');
      g.materiale.push({ id: a.id, testo: testo(a.testo, LIMITI.voce, 'Materiale'), chi: null });
      break;
    case 'materiale_togli': {
      const n = g.materiale.length;
      g.materiale = g.materiale.filter((v) => v.id !== a.voce);
      if (g.materiale.length === n) return null;
      break;
    }
    case 'materiale_prendo': {
      const v = g.materiale.find((x) => x.id === a.voce);
      if (!v || (a.prendo ? v.chi === uid : v.chi !== uid)) return null;
      if (v.chi && v.chi !== uid) no(`"${v.testo}" lo porta gia' un'altra persona`);
      v.chi = a.prendo ? uid : null;
      break;
    }
    case 'rientrati':
      if (g.rientrati) return null;
      g.rientrati = a.at;
      g.posizioni = {}; // finita l'uscita le posizioni non servono piu'
      for (const s of g.sos) if (s.chiuso) { delete s.lat; delete s.lng; }
      break;
    case 'promuovi': {
      const m = g.membri.find((x) => x.uid === a.uid) ?? no('Persona non trovata');
      if (m.ruolo === 'capo') return null;
      m.ruolo = 'capo';
      break;
    }
    case 'rimuovi':
      if (a.uid === uid) no('Per uscire usa "Lascia l\'uscita"');
      if (!g.membri.some((m) => m.uid === a.uid)) return null;
      togli(g, a.uid);
      break;
    case 'esci':
      togli(g, uid);
      break;
    default:
      return no('Azione sconosciuta');
  }
  return { tipo: a.tipo };
}

function togli(g: Gruppo, uid: string): void {
  g.membri = g.membri.filter((m) => m.uid !== uid);
  delete g.posizioni[uid];
  for (const v of g.materiale) if (v.chi === uid) v.chi = null;
  // un gruppo non resta mai senza capo: passa al membro piu' anziano
  if (g.membri.length && !g.membri.some((m) => m.ruolo === 'capo')) g.membri[0].ruolo = 'capo';
}

export function entra(g: Gruppo, chi: { uid: string; nome: string }, alle: number): boolean {
  if (g.membri.some((m) => m.uid === chi.uid)) return false;
  if (g.membri.length >= LIMITI.membri) no('Uscita al completo');
  g.membri.push({ uid: chi.uid, nome: chi.nome, ruolo: 'membro', dal: alle });
  return true;
}

// Codice invito: senza caratteri che si confondono (0/O, 1/I/L).
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function nuovoCodice(): string {
  let s = '';
  while (s.length < 8) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 248 && s.length < 8) s += ALFABETO[b % 31];
  return s;
}
export const normalizzaCodice = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const codiceValido = (s: string): boolean => /^[A-HJKMNP-Z2-9]{8}$/.test(s);
export const idValido = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9-]{8,40}$/.test(s);

/** Distanza in metri e direzione in gradi da A a B. */
export function rotta(a: { lat: number; lng: number }, b: { lat: number; lng: number }): { metri: number; gradi: number } {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  const y = Math.sin(dLng) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(dLng);
  return { metri: 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))), gradi: (Math.atan2(y, x) / r + 360) % 360 };
}
export const punto = (gradi: number): string => ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ovest', 'ovest', 'nord-ovest'][Math.round(gradi / 45) % 8];
export const distanza = (m: number): string => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace('.', ',')} km`);
