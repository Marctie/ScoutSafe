import { evictDurableObject, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chiedi, conUscita, env, eventi, id, uscita, utente } from "./aiuti.ts";
import { AzioneRifiutata, applica, type Azione, distanza, type Gruppo, nuovoCodice, nuovoGruppo, punto, rotta } from "../../src/app/uscite/logica.ts";

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
const fai = (gid: string, token: string, a: Record<string, unknown>) => chiedi("POST", `/uscite/${gid}`, { id: id(), at: Date.now(), ...a }, token);

describe("uscite", () => {
  it("crea, invita, entra, scrive, esce", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    const r = await chiedi("POST", "/uscite/entra", { codice: `${codice.slice(0, 4)}-${codice.slice(4)}`.toLowerCase() }, b.token);
    expect(r.d.gruppo.membri.map((m: any) => [m.nome, m.ruolo])).toEqual([["Anna", "capo"], ["Bea", "membro"]]);
    expect(JSON.stringify(r.d)).not.toContain("@example.org"); // le email non si vedono tra partecipanti
    await fai(gid, b.token, { tipo: "messaggio", testo: "Ciao!" });
    expect((await chiedi("GET", "/uscite", undefined, a.token)).d.uscite[0].messaggi.map((m: any) => m.testo)).toEqual(["Ciao!"]);
    await fai(gid, a.token, { tipo: "esci" });
    const g = (await chiedi("GET", `/uscite/${gid}`, undefined, b.token)).d.gruppo;
    expect(g.membri.map((m: any) => [m.nome, m.ruolo])).toEqual([["Bea", "capo"]]); // mai senza capo
    await fai(gid, b.token, { tipo: "esci" });
    expect((await chiedi("GET", `/uscite/${gid}`, undefined, b.token)).stato).toBe(404);
    expect((await chiedi("POST", "/uscite/entra", { codice }, a.token)).stato).toBe(404);
  });
  it("chi e' fuori dal gruppo non legge e non scrive, nemmeno con l'id; dopo l'espulsione nemmeno", async () => {
    const a = await utente("Anna"), b = await utente("Bea"), x = await utente("Estraneo");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    await fai(gid, a.token, { tipo: "messaggio", testo: "segreto-chat" });
    const letto = async (t: string) => [await chiedi("GET", `/uscite/${gid}`, undefined, t), await fai(gid, t, { tipo: "messaggio", testo: "intruso" }), await fai(gid, t, { tipo: "posizione", lat: 1, lng: 1, precisione: 5 }), await chiedi("GET", `/uscite/${gid}/live`, undefined, undefined, { upgrade: "websocket", "sec-websocket-protocol": `scoutsafe, ${t}` })];
    for (const r of await letto(x.token)) { expect(r.stato).toBe(404); expect(JSON.stringify(r.d)).not.toContain("segreto"); }
    expect((await chiedi("GET", "/uscite", undefined, x.token)).d.uscite).toEqual([]);
    expect((await chiedi("POST", "/uscite", { id: gid, codice: nuovoCodice(), uscita: uscita() }, x.token)).stato).toBe(409);
    expect((await fai(gid, a.token, { tipo: "rimuovi", uid: b.uid })).stato).toBe(200);
    for (const r of await letto(b.token)) expect(r.stato).toBe(404);
    expect((await chiedi("GET", "/uscite", undefined, b.token)).d.uscite).toEqual([]);
  });
  it("riservato ai capi", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    for (const x of [{ tipo: "modifica", uscita: uscita() }, { tipo: "appello" }, { tipo: "rientrati" }, { tipo: "rimuovi", uid: a.uid }, { tipo: "promuovi", uid: b.uid }, { tipo: "materiale_togli", voce: "base-0" }]) {
      expect((await fai(gid, b.token, x)).stato, x.tipo).toBe(422);
    }
    await fai(gid, a.token, { tipo: "promuovi", uid: b.uid });
    expect((await fai(gid, b.token, { tipo: "appello" })).stato).toBe(200);
  });
  it("un'azione rimandata due volte (risposta persa) vale una volta sola, anche nel tracciamento", async () => {
    const a = await utente("Doppia");
    const { gid } = await conUscita(a.token);
    const m = { id: id(), at: Date.now() - 3_600_000, tipo: "messaggio", testo: "da offline" };
    for (let i = 0; i < 3; i++) expect((await chiedi("POST", `/uscite/${gid}`, m, a.token)).stato).toBe(200);
    const g = (await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d.gruppo;
    expect(g.messaggi).toHaveLength(1);
    expect(g.messaggi[0].alle).toBe(m.at); // l'ora vera, non quella di arrivo
    await vi.waitFor(async () => expect((await eventi()).filter((e) => e.name === "messaggio_inviato" && e.user_label === a.email)).toHaveLength(1));
  });
  it("creazione ripetuta con lo stesso id: stessa uscita", async () => {
    const a = await utente();
    const d = { id: id(), codice: nuovoCodice(), uscita: uscita(), at: Date.now() };
    expect((await chiedi("POST", "/uscite", d, a.token)).stato).toBe(201);
    expect((await chiedi("POST", "/uscite", d, a.token)).stato).toBe(200);
    expect((await chiedi("GET", "/uscite", undefined, a.token)).d.uscite).toHaveLength(1);
  });
  it("dati non validi: rifiutati senza rovinare l'uscita", async () => {
    const a = await utente();
    const { gid } = await conUscita(a.token);
    const prima = (await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d;
    for (const x of [{ tipo: "messaggio", testo: " " }, { tipo: "messaggio", testo: "x".repeat(1001) }, { tipo: "posizione", lat: 91, lng: 0, precisione: 1 }, { tipo: "posizione", lat: "1", lng: 0, precisione: 1 }, { tipo: "boh" },
      { tipo: "modifica", uscita: uscita({ rientro: 1 }) }, { tipo: "modifica", uscita: null }, { tipo: "messaggio", testo: { a: 1 } }]) expect((await fai(gid, a.token, x)).stato, JSON.stringify(x)).toBe(422);
    expect((await chiedi("POST", `/uscite/${gid}`, { id: "x", tipo: "appello" }, a.token)).stato).toBe(400);
    expect((await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d).toEqual(prima);
  });
  it("nel tracciamento non finisce mai alcun contenuto", async () => {
    const a = await utente("Privata");
    const { gid } = await conUscita(a.token);
    for (const x of [{ tipo: "messaggio", testo: "testo-segreto" }, { tipo: "posizione", lat: 41.123456, lng: 12.654321, precisione: 5 }, { tipo: "sos", testo: "aiuto-segreto", lat: 41.123456, lng: 12.654321 }, { tipo: "materiale_aggiungi", testo: "voce-segreta" }]) await fai(gid, a.token, x);
    await vi.waitFor(async () => expect((await eventi()).filter((e) => e.user_label === a.email).map((e) => e.name)).toEqual(expect.arrayContaining(["uscita_creata", "messaggio_inviato", "posizione_condivisa", "sos_inviato", "materiale_aggiornato"])));
    const tutto = JSON.stringify(await eventi());
    for (const s of ["segret", "Segreto", "41.12", "12.65", "Natale", gid]) expect(tutto, s).not.toContain(s);
  });
  it("resiste al riavvio del server", async () => {
    const a = await utente();
    const { gid } = await conUscita(a.token);
    await fai(gid, a.token, { tipo: "messaggio", testo: "resta" });
    await evictDurableObject(env.USCITE.getByName(gid));
    await evictDurableObject(env.REGISTRO.getByName("main"));
    expect((await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d.gruppo.messaggi[0].testo).toBe("resta");
  });
  it("tempo reale: chi ha la chat aperta riceve subito, chi viene tolto viene scollegato", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    const r = await (exports as unknown as { default: Fetcher }).default.fetch(`https://scoutsafe.test/api/uscite/${gid}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `scoutsafe, ${b.token}` } });
    expect(r.status).toBe(101);
    const ws = r.webSocket!, arrivati: any[] = [];
    let chiuso = 0;
    ws.accept();
    ws.addEventListener("message", (e) => arrivati.push(e.data === "pong" ? "pong" : JSON.parse(String(e.data))));
    ws.addEventListener("close", (e) => { chiuso = e.code; });
    ws.send("ping");
    await fai(gid, a.token, { tipo: "messaggio", testo: "in diretta" });
    await vi.waitFor(() => expect(arrivati.some((x) => x.messaggio?.testo === "in diretta")).toBe(true));
    expect(arrivati).toContain("pong");
    expect(arrivati[0].gruppo.id).toBe(gid);
    await fai(gid, a.token, { tipo: "rimuovi", uid: b.uid });
    await vi.waitFor(() => expect(chiuso).toBe(4403));
  });
  it("chi viene tolto non rientra con il codice vecchio; con quello nuovo si entra", async () => {
    const a = await utente("Anna"), b = await utente("Bea"), c = await utente("Carlo");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    const { d } = await fai(gid, a.token, { tipo: "rimuovi", uid: b.uid });
    expect(d.gruppo.codice).not.toBe(codice);
    expect((await chiedi("POST", "/uscite/entra", { codice }, b.token)).stato).toBe(404);
    expect((await chiedi("POST", "/uscite/entra", { codice: d.gruppo.codice }, c.token)).stato).toBe(200);
    expect((await chiedi("GET", "/uscite", undefined, b.token)).d.uscite).toHaveLength(0);
  });
  it("cambio password: la chat aperta sugli altri dispositivi si chiude", async () => {
    const a = await utente();
    const { gid } = await conUscita(a.token);
    const r = await (exports as any).default.fetch(`https://scoutsafe.test/api/uscite/${gid}/live`, { headers: { upgrade: "websocket", "sec-websocket-protocol": `scoutsafe, ${a.token}` } });
    let chiuso = 0;
    r.webSocket.accept(); r.webSocket.addEventListener("close", (e: CloseEvent) => { chiuso = e.code; });
    await chiedi("POST", "/password", { attuale: "password-buona", nuova: "password-nuova" }, a.token);
    await vi.waitFor(() => expect(chiuso).toBe(4401));
  });
  it("posizione arrivata dopo il rientro: non si conserva", async () => {
    const a = await utente();
    const { gid } = await conUscita(a.token);
    await fai(gid, a.token, { tipo: "rientrati" });
    const { d } = await fai(gid, a.token, { tipo: "posizione", lat: 41, lng: 12, precisione: 5 });
    expect(d.gruppo.posizioni).toEqual({});
  });
  it("uscita vecchia mai confermata: si cancella lo stesso dopo 60 giorni", async () => {
    const a = await utente(), ora = Date.now();
    const { gid } = await conUscita(a.token, { ritrovo: ora - 100 * 86_400_000, rientro: ora - 99 * 86_400_000 });
    const t = await (runInDurableObject as any)(env.USCITE.getByName(gid), (_: any, s: any) => s.storage.getAlarm());
    expect(Math.round((Number(t) - ora) / 86_400_000)).toBe(60);
  });
  it("ogni modifica fa crescere la versione del gruppo", async () => {
    const a = await utente();
    const { gid } = await conUscita(a.token);
    const rev = async () => (await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d.gruppo.rev as number;
    const prima = await rev();
    await fai(gid, a.token, { tipo: "messaggio", testo: "uno" });
    expect(await rev()).toBe(prima + 1);
  });
  it("promemoria, mancato rientro e cancellazione dopo 60 giorni", async () => {
    const a = await utente();
    const { gid, codice } = await conUscita(a.token);
    const u: any = env.USCITE.getByName(gid);
    const avvisi: string[] = [];
    const scatta = async (t: number) => {
      vi.useFakeTimers({ now: t, toFake: ["Date"] });
      await (runInDurableObject as any)(u, (o: any) => { o.avvisa = (_: string[], x: any) => { avvisi.push(x.testo); }; });
      await runDurableObjectAlarm(u);
    };
    const { ritrovo, rientro } = (await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).d.gruppo.uscita;
    await scatta(ritrovo - 86_400_000 + 5); await scatta(ritrovo - 3_600_000 + 5); await scatta(rientro + 3_600_000 + 5);
    expect(avvisi.map((x) => x.split(/[!:.]/)[0])).toEqual(["Si parte domani", "Ritrovo tra un'ora", "Il rientro era previsto un'ora fa"]);
    await scatta(rientro + 60 * 86_400_000 + 5);
    vi.useRealTimers();
    expect((await chiedi("GET", `/uscite/${gid}`, undefined, a.token)).stato).toBe(404);
    expect((await chiedi("POST", "/uscite/entra", { codice }, a.token)).stato).toBe(404);
  });
  it("eliminando l'account si esce anche dalle uscite", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    await chiedi("DELETE", "/account", { password: "password-buona" }, a.token);
    expect((await chiedi("GET", `/uscite/${gid}`, undefined, b.token)).d.gruppo.membri.map((m: any) => m.nome)).toEqual(["Bea"]);
  });
});

describe("regole condivise con il telefono", () => {
  const g = (): Gruppo => { const x = nuovoGruppo("gruppo-1", "ABCDEFGH", uscita(), { uid: "a", nome: "Anna" }, 1); x.membri.push({ uid: "b", nome: "Bea", ruolo: "membro", dal: 2 }); return x; };
  const az = (a: object, at = Date.now()) => ({ id: id(), at, ...a }) as Azione;
  it("appello: risponde chi c'e', l'appello vecchio non conta", () => {
    const x = g(), primo = az({ tipo: "appello" }, 10), secondo = az({ tipo: "appello" }, 20);
    applica(x, primo, "a"); applica(x, secondo, "a");
    expect(applica(x, az({ tipo: "presente", appello: primo.id }), "b")).toBeNull();
    applica(x, az({ tipo: "presente", appello: secondo.id }, 30), "b");
    expect(x.appello!.presenti).toEqual({ a: 20, b: 30 });
    expect(applica(x, primo, "a")).toBeNull();
  });
  it("SOS: lo chiude chi l'ha lanciato o un capo", () => {
    const x = g(), s = az({ tipo: "sos", testo: "" });
    applica(x, s, "a");
    expect(() => applica(x, az({ tipo: "sos_chiuso", sos: s.id }), "b")).toThrow(AzioneRifiutata);
    applica(x, az({ tipo: "sos_chiuso", sos: s.id }), "a");
    expect(x.sos[0].chiuso).not.toBeNull();
  });
  it("materiale: una voce la porta una persona sola; chi esce la libera", () => {
    const x = g();
    applica(x, az({ tipo: "materiale_prendo", voce: "base-0", prendo: true }), "b");
    expect(() => applica(x, az({ tipo: "materiale_prendo", voce: "base-0", prendo: true }), "a")).toThrow(/gia'/);
    applica(x, az({ tipo: "esci" }), "b");
    expect(x.materiale[0].chi).toBeNull();
  });
  it("posizione: vale la piu' recente; al rientro si cancellano tutte", () => {
    const x = g();
    applica(x, az({ tipo: "posizione", lat: 2, lng: 2, precisione: 9 }, 200), "b");
    expect(applica(x, az({ tipo: "posizione", lat: 1, lng: 1, precisione: 9 }, 100), "b")).toBeNull();
    applica(x, az({ tipo: "rientrati" }), "a");
    expect(x.posizioni).toEqual({});
  });
  it("messaggi arrivati fuori ordine: ordinati per ora, al massimo 300", () => {
    const x = g();
    for (let i = 0; i < 310; i++) applica(x, az({ tipo: "messaggio", testo: `m${i}` }, 1000 - i), "a");
    expect(x.messaggi).toHaveLength(300);
    expect(x.messaggi.at(-1)!.testo).toBe("m0");
  });
  it("distanza e direzione", () => {
    const r = rotta({ lat: 41.9, lng: 12.5 }, { lat: 45.46, lng: 9.19 }); // Roma-Milano
    expect(r.metri / 1000).toBeGreaterThan(470); expect(r.metri / 1000).toBeLessThan(485);
    expect(punto(r.gradi)).toBe("nord-ovest");
    expect([distanza(12.4), distanza(1540), distanza(56_000)]).toEqual(["12 m", "1,5 km", "56 km"]);
  });
});
