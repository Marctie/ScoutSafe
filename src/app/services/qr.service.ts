import { Injectable } from '@angular/core';
import * as QRCode from 'qrcode';
import { codiceValido, idValido, Messaggio, normalizzaCodice, Uscita, validaUscita } from '../uscite/logica';
import { SITO } from '../versione';

export type Letto =
  | { tipo: 'invito'; codice: string; dati: { gid: string; codice: string; uscita: Uscita } | null }
  | { tipo: 'messaggi'; gid: string; messaggi: Messaggio[] };

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(Array.from(b, x => String.fromCharCode(x)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const daB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function passa(dati: Uint8Array, flusso: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([dati as BlobPart]).stream().pipeThrough(flusso as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());
}
/** C = compresso, N = no (browser vecchi). */
async function impacca(o: unknown): Promise<string> {
  const grezzo = enc.encode(JSON.stringify(o));
  return 'CompressionStream' in window ? 'C' + b64u(await passa(grezzo, new CompressionStream('deflate-raw'))) : 'N' + b64u(grezzo);
}
async function spacca(s: string): Promise<unknown> {
  if (s.length > 4000) throw new Error('troppo grande');
  const b = daB64u(s.slice(1));
  return JSON.parse(new TextDecoder().decode(s[0] === 'C' ? await passa(b, new DecompressionStream('deflate-raw')) : b));
}

/** Codici QR: inviti che funzionano senza rete e "passaparola" dei messaggi da un telefono all'altro. */
@Injectable({ providedIn: 'root' })
export class QrService {
  immagine(testo: string): Promise<string> { return QRCode.toDataURL(testo, { errorCorrectionLevel: 'L', margin: 2, width: 720, color: { dark: '#1d3522', light: '#ffffff' } }); }

  link(codice: string): string { return `${SITO}/app/#/invito/${codice}`; }
  /** Con dentro il programma: chi lo inquadra entra anche senza rete. E' un normale indirizzo, va bene anche la fotocamera del telefono. */
  async invito(gid: string, codice: string, u: Uscita): Promise<string> {
    const d = await impacca([gid, u.nome, u.tipo, u.destinazione.nome, u.destinazione.lat ?? null, u.destinazione.lng ?? null, u.ritrovo, u.rientro, u.luogoRitrovo, u.emergenza.nome, u.emergenza.telefono]);
    return `${this.link(codice)}?d=${d}`;
  }
  async leggiInvito(codice: string, d: string | null): Promise<Extract<Letto, { tipo: 'invito' }>> {
    codice = normalizzaCodice(codice);
    if (!codiceValido(codice)) throw new Error('Codice invito non valido');
    if (!d) return { tipo: 'invito', codice, dati: null };
    try {
      const [gid, nome, tipo, dest, lat, lng, ritrovo, rientro, luogo, chi, tel] = (await spacca(d)) as never[];
      if (!idValido(gid)) throw new Error();
      return { tipo: 'invito', codice, dati: { gid, codice, uscita: validaUscita({ nome, tipo, destinazione: { nome: dest, lat: lat ?? undefined, lng: lng ?? undefined }, ritrovo, rientro, luogoRitrovo: luogo, emergenza: { nome: chi, telefono: tel }, note: '' }) } };
    } catch {
      return { tipo: 'invito', codice, dati: null };
    }
  }
  /** Gli ultimi messaggi che entrano in un QR ancora facile da inquadrare. */
  async messaggi(gid: string, tutti: Messaggio[]): Promise<{ testo: string; quanti: number }> {
    for (let n = Math.min(tutti.length, 12); n > 0; n--) {
      const testo = 'SCOUTSAFE:' + (await impacca([gid, ...tutti.slice(-n).map(m => [m.id, m.uid, m.nome, m.testo, m.alle])]));
      if (testo.length <= 1100 || (n === 1 && testo.length <= 2900)) return { testo, quanti: n }; // oltre 2953 byte un QR non esiste
      if (n === 1) throw new Error('L\'ultimo messaggio è troppo lungo per un QR');
    }
    throw new Error('Non ci sono ancora messaggi da passare');
  }
  async leggi(testo: string): Promise<Letto> {
    const m = /#\/invito\/([A-Za-z0-9-]+)(?:\?d=([\w-]+))?/.exec(testo);
    if (m) return this.leggiInvito(m[1], m[2] ?? null);
    if (!testo.startsWith('SCOUTSAFE:')) throw new Error('Questo QR non è di ScoutSafe');
    try {
      const [gid, ...righe] = (await spacca(testo.slice(10))) as [string, ...[string, string, string, string, number][]];
      const messaggi = righe.filter(r => idValido(r[0]) && r.slice(1, 4).every(x => typeof x === 'string') && typeof r[4] === 'number')
        .map(r => ({ id: r[0], uid: r[1], nome: r[2].slice(0, 40), testo: r[3].slice(0, 1000), alle: Math.min(r[4], Date.now()) }));
      return { tipo: 'messaggi', gid, messaggi };
    } catch {
      throw new Error('QR rovinato o incompleto: riprova');
    }
  }
}
