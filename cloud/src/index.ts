import { type Azione, idValido, normalizzaCodice, type Uscita } from "../../src/app/uscite/logica.ts";
import { apri, type Env, ErroreApi, type EventoApp, type Origine, type Utente } from "./tipi.ts";

export { Registro } from "./registro.ts";
export { UscitaDO } from "./uscita.ts";
export { Telemetria } from "./telemetria.ts";

const MAX_CORPO = 64 * 1024;
/** Altri indirizzi da cui puo' girare la stessa app: vecchio sito e app Android. */
const ORIGINI = new Set(["https://marctie.github.io", "https://localhost", "capacitor://localhost"]);

/** Azioni nelle uscite -> nome dell'evento per il bot. Solo che l'azione e' avvenuta: mai testi, luoghi o coordinate. */
const EVENTI: Partial<Record<Azione["tipo"], string>> = {
  modifica: "uscita_modificata", messaggio: "messaggio_inviato", posizione: "posizione_condivisa", posizione_tolta: "posizione_tolta",
  appello: "appello_avviato", presente: "appello_risposto", sos: "sos_inviato", sos_chiuso: "sos_chiuso", materiale_aggiungi: "materiale_aggiornato",
  materiale_togli: "materiale_aggiornato", materiale_prendo: "materiale_aggiornato", rientrati: "uscita_rientrati", promuovi: "membro_promosso",
  rimuovi: "membro_rimosso", esci: "uscita_lasciata",
};

/** Con IPv6 ogni casa ha miliardi di indirizzi: per i limiti conta la rete (/64). */
function rete(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [a, b = ""] = ip.split("::").map((x) => x.split(":").filter(Boolean)) as [string[], string[]];
  return [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b].slice(0, 4).join(":");
}
function origine(r: Request): Origine {
  const t = (n: string, re: RegExp) => { const v = r.headers.get(n) ?? ""; return re.test(v) ? v : null; };
  return {
    dispositivo: t("x-dispositivo", /^[\w-]{8,40}$/),
    piattaforma: t("x-piattaforma", /^(android|ios-app|ios-safari|web)$/) ?? "web",
    versione: t("x-versione", /^[\w.-]{1,20}$/) ?? "",
    ip: rete(r.headers.get("cf-connecting-ip") ?? "locale"),
  };
}
async function corpo<T extends object>(r: Request): Promise<T> {
  const dec = new TextDecoder();
  let n = 0, testo = "";
  if (r.body) for await (const x of r.body as unknown as AsyncIterable<Uint8Array>) {
    if ((n += x.byteLength) > MAX_CORPO) throw new ErroreApi(413, "troppo_grande", "Richiesta troppo grande.");
    testo += dec.decode(x, { stream: true });
  }
  testo += dec.decode();
  try {
    const v: unknown = JSON.parse(testo || "{}");
    if (v && typeof v === "object" && !Array.isArray(v)) return v as T;
  } catch { /* sotto */ }
  throw new ErroreApi(400, "json_non_valido", "Richiesta non valida.");
}

async function servi(r: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(r.url);
  const reg = env.REGISTRO.getByName("main");
  const o = origine(r);
  const via = `${r.method} ${url.pathname.slice(4)}`;
  const uscita = (id: string) => env.USCITE.getByName(id);

  /** Password cambiata: anche le chat aperte su altri dispositivi si chiudono. */
  const scollega = async (uid: string) => ctx.waitUntil(reg.usciteDi(uid).then((x) => Promise.allSettled(x.map((id) => uscita(id).scollega(uid)))));

  switch (via) {
    case "GET /salute": return Response.json({ ok: true });
    case "POST /registrazione": return Response.json(apri(await reg.registra(await corpo(r), o)), { status: 201 });
    case "POST /accesso": return Response.json(apri(await reg.accedi(await corpo(r), o)));
    case "POST /recupero": {
      const d = apri(await reg.recupera(await corpo(r), o));
      await scollega(d.utente.uid);
      return Response.json(d);
    }
  }

  const live = /^\/uscite\/([\w-]+)\/live$/.exec(url.pathname.slice(4));
  // il browser non puo' aggiungere intestazioni a un WebSocket: il gettone viaggia come sottoprotocollo
  const token = live ? (r.headers.get("sec-websocket-protocol")?.split(",")[1]?.trim() ?? "") : (r.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
  const io: Utente | null = token ? await reg.utente(token) : null;

  if (via === "POST /eventi") {
    const { eventi } = await corpo<{ eventi: unknown }>(r);
    return Response.json({ ricevuti: await reg.eventi(io, o, eventi) }); // anche senza accesso: gli errori della pagina di accesso contano
  }
  if (!io) throw new ErroreApi(401, "sessione_scaduta", "Accedi di nuovo per continuare.");
  const traccia = (nome: string, a?: Azione, dettagli?: Record<string, unknown>) => {
    const e: EventoApp = { tipo: "event", nome, alle: a?.at, id: a ? `az-${a.id}` : undefined, dettagli };
    ctx.waitUntil(reg.evento(io, o, e));
  };

  if (live) {
    if (r.headers.get("upgrade") !== "websocket" || !idValido(live[1])) throw new ErroreApi(400, "richiesta_non_valida", "Richiesta non valida.");
    const h = new Headers(r.headers);
    h.set("x-uid", io.uid);
    return uscita(live[1]).fetch(new Request(r.url, { headers: h }));
  }

  switch (via) {
    case "GET /io": return Response.json({ utente: io });
    case "POST /uscita-account": await reg.esci(token, io, o, (await corpo<{ endpoint?: string }>(r)).endpoint); return Response.json({ ok: true });
    case "POST /password": {
      const d = apri(await reg.cambiaPassword(io, await corpo(r), o));
      await scollega(io.uid);
      return Response.json(d);
    }
    case "POST /codice-recupero": return Response.json(apri(await reg.rigeneraCodice(io, await corpo(r), o)));
    case "DELETE /account": {
      apri(await reg.confermaPassword(io, (await corpo<{ password?: unknown }>(r)).password));
      for (const id of await reg.usciteDi(io.uid)) await uscita(id).azione(io.uid, { id: crypto.randomUUID(), at: Date.now(), tipo: "esci" });
      await reg.elimina(io, o);
      return Response.json({ ok: true });
    }
    case "GET /push": return Response.json({ chiave: env.VAPID_PUBBLICA });
    case "POST /push": apri(await reg.registraPush(io, await corpo(r), o)); return Response.json({ ok: true });
    case "DELETE /push": await reg.togliPush(io, (await corpo<{ endpoint?: string }>(r)).endpoint, o); return Response.json({ ok: true });
    case "POST /push/prova": return Response.json(apri(await reg.provaPush(io, o)));
    case "GET /uscite": {
      const tutte = await Promise.all((await reg.usciteDi(io.uid)).map(async (id) => {
        const e = await uscita(id).stato(io.uid);
        if (!e.ok) await reg.togli(io.uid, id);
        return e.ok ? e.dati : null;
      }));
      return Response.json({ uscite: tutte.filter(Boolean) });
    }
    case "POST /uscite": {
      const d = await corpo<{ id: string; codice: string; uscita: Uscita; at?: number }>(r);
      if (!idValido(d.id)) throw new ErroreApi(400, "id_non_valido", "Richiesta non valida.");
      const codice = normalizzaCodice(String(d.codice ?? ""));
      apri(await reg.prenota(io.uid, d.id, codice));
      const { gruppo, nuova } = apri(await uscita(d.id).crea(d.id, { ...d, codice }, io));
      await reg.aggiungi(io.uid, d.id);
      if (nuova) traccia("uscita_creata", { id: d.id, at: d.at ?? Date.now() } as Azione, { tipo: gruppo.uscita.tipo });
      return Response.json({ gruppo }, { status: nuova ? 201 : 200 });
    }
    case "POST /uscite/entra": {
      const { codice } = await corpo<{ codice?: string }>(r);
      const pulito = normalizzaCodice(String(codice ?? ""));
      const id = apri(await reg.cercaCodice(io.uid, pulito));
      const { gruppo, nuovo } = apri(await uscita(id).entra(io, pulito));
      await reg.aggiungi(io.uid, id);
      if (nuovo) traccia("uscita_entrato", undefined, { persone: gruppo.membri.length });
      return Response.json({ gruppo });
    }
  }

  const m = /^(GET|POST) \/uscite\/([\w-]+)$/.exec(via);
  if (m && idValido(m[2])) {
    if (m[1] === "GET") return Response.json({ gruppo: apri(await uscita(m[2]).stato(io.uid)) });
    const a = await corpo<Azione>(r);
    const { gruppo, effetto, chiusa } = apri(await uscita(m[2]).azione(io.uid, a));
    const nome = effetto && EVENTI[effetto.tipo];
    if (nome) traccia(nome, a, effetto.tipo === "appello" ? { persone: gruppo!.membri.length } : effetto.tipo === "esci" && chiusa ? { chiusa: true } : undefined);
    return Response.json({ gruppo });
  }
  throw new ErroreApi(404, "non_trovato", "Indirizzo inesistente.");
}

export default {
  async fetch(r, env, ctx): Promise<Response> {
    const url = new URL(r.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS ? env.ASSETS.fetch(r) : new Response("Not found", { status: 404 });
    const da = r.headers.get("origin") ?? "";
    const cors: Record<string, string> = ORIGINI.has(da) ? { "access-control-allow-origin": da, vary: "origin" } : {};
    if (r.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET, POST, DELETE", "access-control-allow-headers": "authorization, content-type, x-dispositivo, x-piattaforma, x-versione", "access-control-max-age": "86400" } });
    }
    let risposta: Response;
    try {
      risposta = await servi(r, env, ctx);
      if (risposta.status === 101) return risposta;
    } catch (e) {
      if (e instanceof ErroreApi) risposta = Response.json({ codice: e.codice, messaggio: e.message }, { status: e.stato });
      else {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("Errore interno:", e instanceof Error ? e.stack : e);
        // nel percorso i codici delle uscite diventano :id
        const dove = url.pathname.replace(/[\w-]{20,}/g, ":id");
        ctx.waitUntil(env.REGISTRO.getByName("main").evento(null, origine(r), { tipo: "error", nome: "errore_server", dettagli: { msg: msg.slice(0, 500), page: dove } }).catch(() => undefined));
        risposta = Response.json({ codice: "errore_interno", messaggio: "Il servizio ha un problema momentaneo. Riprova tra poco." }, { status: 500 });
      }
    }
    const h = new Headers(risposta.headers);
    for (const [k, v] of Object.entries({ ...cors, "cache-control": "no-store", "x-content-type-options": "nosniff" })) h.set(k, v);
    return new Response(risposta.body, { status: risposta.status, headers: h });
  },
} satisfies ExportedHandler<Env>;
