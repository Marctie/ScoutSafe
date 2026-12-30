import { describe, expect, it } from "vitest";
import { chiedi, env, eventi, registro, utente } from "./aiuti.ts";

describe("account", () => {
  it("registrazione, uscita, rientro; la password non e' mai salvata in chiaro", async () => {
    const u = await utente();
    expect((await chiedi("GET", "/io", undefined, u.token)).d.utente).toEqual({ uid: u.uid, email: u.email, nome: "Anna" });
    await chiedi("POST", "/uscita-account", {}, u.token);
    expect((await chiedi("GET", "/io", undefined, u.token)).stato).toBe(401);
    const r = await chiedi("POST", "/accesso", { email: ` ${u.email.toUpperCase()} `, password: "password-buona" });
    expect(r.stato).toBe(200);
    expect(r.d.utente.uid).toBe(u.uid);
    expect(JSON.stringify(r.d)).not.toMatch(/password|recupero/i);
  });
  it("rifiuta dati non validi e doppioni con un messaggio chiaro", async () => {
    const buono = { email: "ok@example.org", nome: "Luca", password: "password-buona", consenso: true };
    for (const [x, codice] of [[{ email: "no" }, "email_non_valida"], [{ email: "<b>@a.it" }, "email_non_valida"], [{ nome: " " }, "nome_mancante"], [{ password: "corta" }, "password_debole"], [{ consenso: false }, "consenso_mancante"]] as const) {
      const r = await chiedi("POST", "/registrazione", { ...buono, ...x });
      expect([r.stato, r.d.codice]).toEqual([400, codice]);
    }
    const u = await utente();
    const r = await chiedi("POST", "/registrazione", { ...buono, email: u.email.toUpperCase() });
    expect([r.stato, r.d.codice]).toEqual([409, "email_registrata"]);
    expect((await chiedi("POST", "/registrazione", "{rotto")).stato).toBe(400);
    expect((await chiedi("POST", "/registrazione", "x".repeat(70_000))).stato).toBe(413);
  });
  it("due registrazioni contemporanee con la stessa email: ne passa una sola", async () => {
    const d = { email: "gara@example.org", nome: "Gara", password: "password-buona", consenso: true };
    const r = await Promise.all([1, 2, 3].map(() => chiedi("POST", "/registrazione", d)));
    expect(r.map((x) => x.stato).sort()).toEqual([201, 409, 409]);
  });
  it("password sbagliata: rifiutata e bloccata dopo 8 tentativi dallo stesso posto, senza chiudere fuori il proprietario", async () => {
    const u = await utente("Bruno"), h = { "cf-connecting-ip": "2001:db8:1:2::7" };
    const stati: number[] = [];
    for (let i = 0; i < 12; i++) stati.push((await chiedi("POST", "/accesso", { email: u.email, password: "sbagliata" + i }, undefined, { "cf-connecting-ip": `2001:db8:1:2::${i + 1}` })).stato); // stessa rete IPv6
    expect(stati).toEqual([...Array(8).fill(401), ...Array(4).fill(429)]);
    expect((await chiedi("POST", "/accesso", { email: u.email, password: "password-buona" }, undefined, h)).stato).toBe(429);
    expect((await chiedi("POST", "/accesso", { email: u.email, password: "password-buona" })).stato).toBe(200); // da casa sua entra
    const miei = (await eventi()).filter((e) => e.name === "login_fallito" && e.user_label === u.email);
    expect(miei.map((e) => e.detail.codice)).toEqual([...Array(8).fill("password_errata"), "troppi_tentativi"]);
  });
  it("account inesistente e password errata danno la stessa risposta; l'email digitata non finisce nel tracciamento", async () => {
    const u = await utente();
    const a = await chiedi("POST", "/accesso", { email: "nessuno@example.org", password: "xxxxxxxx" });
    const b = await chiedi("POST", "/accesso", { email: u.email, password: "xxxxxxxx" });
    expect([a.stato, a.d]).toEqual([b.stato, b.d]);
    expect(JSON.stringify(await eventi())).not.toContain("nessuno@example.org");
  });
  it("recupero con il codice personale: vale una volta sola e chiude le altre sessioni", async () => {
    const u = await utente();
    expect(u.recupero).toMatch(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/);
    expect((await chiedi("POST", "/recupero", { email: u.email, codice: "AAAA-BBBB-CCCC-DDDD", password: "nuova-password" })).stato).toBe(401);
    const r = await chiedi("POST", "/recupero", { email: u.email, codice: u.recupero.toLowerCase().replaceAll("-", " "), password: "nuova-password" });
    expect(r.stato).toBe(200);
    expect(r.d.codiceRecupero).not.toBe(u.recupero);
    expect((await chiedi("GET", "/io", undefined, u.token)).stato).toBe(401);
    expect((await chiedi("POST", "/recupero", { email: u.email, codice: u.recupero, password: "altra-password" })).stato).toBe(401);
    expect((await chiedi("POST", "/accesso", { email: u.email, password: "nuova-password" })).stato).toBe(200);
  });
  it("cambio password e nuovo codice chiedono la password attuale", async () => {
    const u = await utente();
    expect((await chiedi("POST", "/password", { attuale: "no", nuova: "nuova-password" }, u.token)).stato).toBe(403);
    const r = await chiedi("POST", "/password", { attuale: "password-buona", nuova: "nuova-password" }, u.token);
    expect((await chiedi("GET", "/io", undefined, u.token)).stato).toBe(401);
    expect((await chiedi("GET", "/io", undefined, r.d.token)).stato).toBe(200);
    expect((await chiedi("POST", "/codice-recupero", { password: "nuova-password" }, r.d.token)).d.codiceRecupero).toMatch(/-/);
  });
  it("eliminazione: spariscono account e accessi", async () => {
    const u = await utente();
    expect((await chiedi("DELETE", "/account", { password: "no" }, u.token)).stato).toBe(403);
    expect((await chiedi("DELETE", "/account", { password: "password-buona" }, u.token)).stato).toBe(200);
    expect((await chiedi("GET", "/io", undefined, u.token)).stato).toBe(401);
    expect((await chiedi("POST", "/accesso", { email: u.email, password: "password-buona" })).stato).toBe(401);
  });
  it("senza accesso non si legge nulla", async () => {
    for (const [m, v] of [["GET", "/uscite"], ["GET", "/io"], ["POST", "/push"], ["GET", "/inesistente"], ["POST", "/uscite/entra"]]) {
      expect((await chiedi(m, v, m === "POST" ? {} : undefined)).stato, v).toBe(401);
      expect((await chiedi(m, v, m === "POST" ? {} : undefined, "x".repeat(43))).stato, v).toBe(401);
    }
  });
  it("solo i siti dell'app possono chiamare il servizio da un browser", async () => {
    expect((await chiedi("GET", "/salute", undefined, undefined, { origin: "https://malvagio.test" })).h.get("access-control-allow-origin")).toBeNull();
    expect((await chiedi("GET", "/salute", undefined, undefined, { origin: "https://marctie.github.io" })).h.get("access-control-allow-origin")).toBe("https://marctie.github.io");
  });
});

describe("tracciamento", () => {
  it("nome utente deciso dal server, niente doppioni, campi non validi scartati", async () => {
    const u = await utente("Carla");
    const e = { id: "evento-unico-1", tipo: "event", nome: "campo_salvato", alle: Date.now() - 1000, dettagli: {}, user_label: "falso@example.org" };
    expect((await chiedi("POST", "/eventi", { eventi: [e, e, { ...e, id: "evento-2-xx", nome: "NON VALIDO" }, null, 7] }, u.token)).d.ricevuti).toBe(1);
    expect((await chiedi("POST", "/eventi", { eventi: [e] }, u.token)).d.ricevuti).toBe(0);
    const miei = (await eventi()).filter((x) => x.name === "campo_salvato");
    expect(miei.map((x) => x.user_label)).toEqual([u.email]);
  });
  it("accetta errori anche senza accesso e si ferma a 120 al minuto per indirizzo, anche cambiando nome al dispositivo", async () => {
    const h = (i: number) => ({ "x-dispositivo": `dispositivo-raffica-${i}`, "cf-connecting-ip": "203.0.113.9" });
    let tot = 0;
    for (let i = 0; i < 5; i++) tot += (await chiedi("POST", "/eventi", { eventi: Array.from({ length: 40 }, (_, k) => ({ id: `raffica-${i}-${k}`, tipo: "error", nome: "errore_js", dettagli: { msg: "x" } })) }, undefined, h(i))).d.ricevuti;
    expect(tot).toBe(120);
  });
  it("da fuori non si inventano SOS, accessi o testi", async () => {
    const u = await utente("Dario"), base = { tipo: "event", alle: Date.now() };
    const manda = async (e: object, t?: string) => (await chiedi("POST", "/eventi", { eventi: [{ ...base, id: "finto-" + crypto.randomUUID(), ...e }] }, t)).d.ricevuti;
    for (const nome of ["sos_inviato", "login", "errore_server", "uscita_creata"]) expect([nome, await manda({ nome }), await manda({ nome }, u.token)]).toEqual([nome, 0, 0]);
    expect(await manda({ tipo: "error", nome: "errore_server" }, u.token)).toBe(0);
    expect(await manda({ nome: "campo_salvato" })).toBe(0);
    expect(await manda({ nome: "campo_salvato", id: "az-prenotato-da-me" }, u.token)).toBe(0);
    expect(await manda({ nome: "rischi_analizzati", dettagli: { livello: "alto", nota: "Ci vediamo al campo segreto", altro: { a: 1 } } }, u.token)).toBe(1);
    expect((await eventi()).find((x) => x.name === "rischi_analizzati" && x.user_label === u.email)!.detail).toEqual({ livello: "alto" });
  });
  it("l'ingresso Telemetria parla come Supabase e non e' raggiungibile da fuori", async () => {
    const { Telemetria } = await import("../src/telemetria.ts");
    const { createExecutionContext } = await import("cloudflare:test");
    const t = new Telemetria(createExecutionContext() as never, env);
    const get = (q: string, h = {}) => t.fetch(new Request(`https://x/rest/v1/app_events?${q}`, { headers: h }));
    await utente("Dario");
    const r = await get("select=*&delivered_at=is.null&order=id.asc&limit=200");
    const righe = await r.json<any[]>();
    expect(righe.length).toBeGreaterThan(0);
    expect(righe.map((x) => x.id)).toEqual(righe.map((x) => x.id).sort((a, b) => a - b));
    expect(Object.keys(righe[0]).sort()).toEqual(["app_version", "client_at", "created_at", "delivered_at", "detail", "device_id", "id", "kind", "name", "platform", "resolved_at", "user_id", "user_label"]);
    expect(righe[0].created_at).toMatch(/^\d{4}-.*Z$/);
    const conta = async () => Number((await get("select=id&delivered_at=is.null&limit=1", { prefer: "count=exact" })).headers.get("content-range")!.split("/")[1]);
    expect(await conta()).toBe(righe.length);
    const p = await t.fetch(new Request(`https://x/rest/v1/app_events?id=in.(${righe.map((x) => x.id).join(",")})`, { method: "PATCH", body: JSON.stringify({ delivered_at: new Date().toISOString(), name: "manomesso" }) }));
    expect(p.status).toBe(204);
    expect(await conta()).toBe(0);
    const dopo = await (await get(`select=*&delivered_at=not.is.null&id=gt.${righe[0].id}&order=id.asc&limit=500`)).json<any[]>();
    expect(dopo.length).toBe(righe.length - 1);
    expect(JSON.stringify(dopo)).not.toContain("manomesso");
    const utenti = await (await t.fetch(new Request("https://x/rest/v1/rpc/telemetry_users", { method: "POST", body: "{}" }))).json<any[]>();
    expect(utenti[0]).toMatchObject({ email: expect.stringContaining("@"), created_at: expect.any(String) });
    expect(JSON.stringify(utenti)).not.toMatch(/v1\./); // nessuna password cifrata
    expect(await (await t.fetch(new Request("https://x/rest/v1/rpc/telemetry_purge", { method: "POST", body: '{"p_days":90}' }))).json()).toBe(0);
    expect((await chiedi("GET", "/rest/v1/app_events")).stato).toBe(401);
    await registro().conta();
  });
});
