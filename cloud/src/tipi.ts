import type { Registro } from "./registro.ts";
import type { UscitaDO } from "./uscita.ts";

export interface Env {
  ASSETS?: Fetcher;
  REGISTRO: DurableObjectNamespace<Registro>;
  USCITE: DurableObjectNamespace<UscitaDO>;
  VAPID_PRIVATA: string;
  VAPID_PUBBLICA: string;
}

export interface Utente { uid: string; email: string; nome: string }
/** Da dove arriva la richiesta: dichiarato dall'app, serve solo al tracciamento. */
export interface Origine { dispositivo: string | null; piattaforma: string; versione: string; ip: string }
export interface EventoApp { id?: string; tipo: "event" | "error"; nome: string; alle?: number; dettagli?: Record<string, unknown> }
export interface Avviso { titolo: string; testo: string; tag: string; url: string; urgente?: boolean }

/** Esito che attraversa i collegamenti tra Durable Object senza perdere il codice d'errore. */
export type Esito<T> = { ok: true; dati: T } | { ok: false; stato: number; codice: string; messaggio: string };
export class ErroreApi extends Error {
  constructor(readonly stato: number, readonly codice: string, messaggio: string) { super(messaggio); }
}
export async function esito<T>(f: () => T | Promise<T>): Promise<Esito<T>> {
  try {
    return { ok: true, dati: await f() };
  } catch (e) {
    if (e instanceof ErroreApi) return { ok: false, stato: e.stato, codice: e.codice, messaggio: e.message };
    throw e;
  }
}
export function apri<T>(r: Esito<T>): T {
  if (!r.ok) throw new ErroreApi(r.stato, r.codice, r.messaggio);
  return r.dati;
}
