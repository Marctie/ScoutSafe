import { env as grezzo, exports } from "cloudflare:workers";
import type { Env, EventoApp } from "../src/tipi.ts";
import type { Uscita } from "../../src/app/uscite/logica.ts";

export const env = grezzo as unknown as Env;
const app = (exports as unknown as { default: Fetcher }).default;
export const registro = () => env.REGISTRO.getByName("main");
let ip = 0;
export const nuovoIp = () => `10.0.${ip >> 8}.${ip++ & 255}`;

export async function chiedi(metodo: string, via: string, corpo?: unknown, token?: string, extra: Record<string, string> = {}) {
  const r = await app.fetch(`https://scoutsafe.test/api${via}`, {
    method: metodo, body: corpo === undefined ? undefined : typeof corpo === "string" ? corpo : JSON.stringify(corpo),
    headers: { "cf-connecting-ip": nuovoIp(), "x-dispositivo": "dispositivo-1", "x-piattaforma": "android", "x-versione": "2.0.0", ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra },
  });
  const testo = await r.text();
  return { stato: r.status, h: r.headers, d: (testo ? JSON.parse(testo) : null) as any };
}
let n = 0;
export async function utente(nome = "Anna") {
  const email = `${nome.toLowerCase()}${n++}@example.org`;
  const r = await chiedi("POST", "/registrazione", { email, nome, password: "password-buona", consenso: true });
  if (r.stato !== 201) throw new Error(JSON.stringify(r.d));
  return { email, token: r.d.token as string, uid: r.d.utente.uid as string, recupero: r.d.codiceRecupero as string };
}
export const id = () => crypto.randomUUID();
export const uscita = (x: Partial<Uscita> = {}): Uscita => ({
  nome: "Uscita di Natale", tipo: "uscita", destinazione: { nome: "Monte Segreto", lat: 41.5, lng: 12.5 }, ritrovo: Date.now() + 3 * 86_400_000,
  rientro: Date.now() + 5 * 86_400_000, luogoRitrovo: "Sede", emergenza: { nome: "Capo", telefono: "+39 333 1234567" }, note: "nota segreta", ...x,
});
export async function conUscita(token: string, x: Partial<Uscita> = {}) {
  const gid = id(), codice = "ABCD" + Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "EFGHJKMNPQRSTUVWXYZ2345678"[b % 25]).join("");
  const r = await chiedi("POST", "/uscite", { id: gid, codice, uscita: uscita(x), at: Date.now() }, token);
  if (r.stato !== 201) throw new Error(JSON.stringify(r.d));
  return { gid, codice };
}
export const eventi = async (consegnati = false) => (await registro().leggi(consegnati, 0, 500)) as unknown as (EventoApp & { id: number; name: string; kind: string; user_label: string | null; detail: Record<string, unknown> })[];
