// Un estraneo prova a leggere o modificare un'uscita altrui con richieste dirette. Crea e cancella due account di prova.
const SITO = process.env.SITO ?? "http://localhost:4280", P = "bosco-e-tenda-42";
let no = 0; const ok = (v, c, x = "") => { console.log((v ? "  ok  " : "  NO  ") + c + (v ? "" : " -> " + JSON.stringify(x))); if (!v) no++; };
const q = async (m, v, b, t, h = {}) => { const r = await fetch(SITO + "/api" + v, { method: m, headers: { "content-type": "application/json", ...(t && { authorization: "Bearer " + t }), ...h }, body: b && JSON.stringify(b) }); const x = await r.text(); let d; try { d = JSON.parse(x); } catch { d = x.slice(0, 80); } return { s: r.status, d }; };
const reg = async n => { const t = Date.now(); const r = await q("POST", "/registrazione", { email: `prova-${n}-${Date.now().toString(36)}@example.com`, nome: n, password: P, consenso: true }); if (!r.d.token) throw new Error(JSON.stringify(r)); console.log(`  registrazione in ${Date.now() - t} ms`); return r.d; };
const a = await reg("Anna"), z = await reg("Zeno"), gid = crypto.randomUUID(), codice = "ABCD" + Array.from(crypto.getRandomValues(new Uint8Array(4)), b => "EFGHJKMNPQRSTUVW"[b % 16]).join("");
try {
  const o = Date.now(), uscita = { nome: "Riservata", tipo: "uscita", destinazione: { nome: "Segreta", lat: 41, lng: 12 }, ritrovo: o + 864e5, rientro: o + 2 * 864e5, luogoRitrovo: "", emergenza: { nome: "", telefono: "" }, note: "" };
  ok((await q("POST", "/uscite", { id: gid, codice, uscita, at: o }, a.token)).s === 201, "uscita creata");
  const az = x => ({ id: crypto.randomUUID(), at: Date.now(), ...x });
  await q("POST", "/uscite/" + gid, az({ tipo: "messaggio", testo: "privato" }), a.token);
  for (const [chi, t] of [["senza accesso", undefined], ["altro account", z.token], ["gettone inventato", "x".repeat(43)]]) {
    const r = [await q("GET", "/uscite/" + gid, undefined, t), await q("POST", "/uscite/" + gid, az({ tipo: "messaggio", testo: "intruso" }), t), await q("POST", "/uscite/" + gid, az({ tipo: "rimuovi", uid: a.utente.uid }), t), await q("GET", "/uscite/" + gid, undefined, t, { "x-uid": a.utente.uid })];
    ok(r.every(x => x.s === 401 || x.s === 404) && !JSON.stringify(r).includes("privato"), chi + ": respinto", r);
  }
  ok((await q("GET", "/uscite", undefined, z.token)).d.uscite.length === 0, "l'elenco altrui e' vuoto");
  const ws = await new Promise(f => { const w = new WebSocket(SITO.replace("http", "ws") + `/api/uscite/${gid}/live`, ["scoutsafe", z.token]); w.onmessage = e => f("DATI " + e.data); w.onerror = w.onclose = () => f("chiuso"); setTimeout(() => f("muto"), 5000); }); ok(ws === "chiuso", "diretta rifiutata", ws);
  ok((await q("POST", "/uscite/entra", { codice: "ABCD2345" }, z.token)).s === 404, "codice inventato");
  for (const v of ["/rest/v1/app_events?select=*", "/api/rest/v1/app_events", "/Telemetria/rest/v1/app_events", "/api/telemetria"]) { const r = await fetch(SITO + v); const x = await r.text(); ok(r.status >= 400 && !x.includes("app_version"), "telemetria irraggiungibile: " + v, r.status); }
  ok((await q("POST", "/eventi", { eventi: [{ id: "finto-12345", tipo: "event", nome: "sos_inviato" }] }, z.token)).d.ricevuti === 0, "eventi inventati scartati");
  const s = []; for (let i = 0; i < 10; i++) s.push((await q("POST", "/accesso", { email: a.utente.email, password: "sbagliata" + i })).s); ok(s.slice(0, 8).every(x => x === 401) && s[9] === 429, "tentativi di accesso limitati", s);
  ok((await fetch(SITO + "/app/ngsw.json")).ok && (await fetch(SITO + "/.dev.vars")).status === 404 && (await fetch(SITO + "/cloudflare.config.ts")).status === 404, "nessun file interno esposto");
} finally { for (const x of [a, z]) ok((await q("DELETE", "/account", { password: P }, x.token)).s === 200, "account di prova cancellato"); }
process.exit(no ? 1 : 0);
