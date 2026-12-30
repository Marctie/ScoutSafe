// Si pubblica una versione nuova mentre l'app e' aperta. Usa un piccolo server suo e i file gia' montati in public/.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, relative } from "node:path";
import { giro, ok, telefono, vedi } from "./base.mjs";
const radice = join(import.meta.dirname, "../public"), v1 = new Map(), v2 = new Map();
const leggi = d => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) leggi(f); else v1.set("/" + relative(radice, f).replaceAll("\\", "/"), readFileSync(f)); } };
leggi(radice);
// versione 2: stessi contenuti, ma ogni file js ha un nome nuovo
const nomi = [...v1.keys()].map(k => /^\/app\/.*\.([0-9a-f]{16})\.js$/.exec(k)?.[1]).filter(Boolean);
const nuovo = h => [...h].reverse().join("");
const rinomina = s => s.replace(/[0-9a-f]{16}/g, h => (nomi.includes(h) ? nuovo(h) : h));
for (const [k, c] of v1) v2.set(rinomina(k), /\.(js|html|json)$/.test(k) ? Buffer.from(rinomina(c.toString("utf8"))) : c);
const manifesto = JSON.parse(v2.get("/app/ngsw.json")); manifesto.timestamp++;
for (const u of Object.keys(manifesto.hashTable)) { const c = v2.get(u); if (c) manifesto.hashTable[u] = createHash("sha1").update(c).digest("hex"); }
v2.set("/app/ngsw.json", Buffer.from(JSON.stringify(manifesto)));
// il pezzo della guida: l'app precarica tutto, quindi per la prova deve mancare fin dall'inizio
const guida = [...v1].filter(([k, c]) => /^\/app\/.*\.js$/.test(k) && c.includes("Prima di partire") && !v1.get("/app/index.html").includes(k.split("/").pop())).map(([k]) => k);
const senzaGuida = { test: u => guida.includes(u) || guida.map(rinomina).includes(u) };
let attuale = v1, lento = 0, rotto = null;
const tipi = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png" };
const server = createServer((q, r) => {
  let u = decodeURIComponent(new URL(q.url, "http://x").pathname); if (u.endsWith("/")) u += "index.html";
  const c = u.startsWith("/api/") || rotto?.test(u) ? null : attuale.get(u);
  setTimeout(() => { r.writeHead(c ? 200 : 404, { "content-type": tipi[extname(u)] ?? "application/octet-stream", "cache-control": "no-store" }); r.end(c ?? ""); }, extname(u) === ".js" ? lento : 0);
});
await new Promise(ok => server.listen(4291, ok));
const S = "http://localhost:4291/app/";
await giro("7 aggiornamento", async b => {
  ok(nomi.length > 10 && [...v2.keys()].some(k => !v1.has(k)), `versione 2 pronta (${nomi.length} file con nome nuovo)`);
  const conta = p => { p.caricate = 0; p.on("load", () => p.caricate++); };
  const a = await telefono(b, "anna", { serviceWorkers: "block" }); conta(a);
  console.log('      pezzi della guida:', guida.join(' '));
  rotto = senzaGuida; await a.goto(S + "#/auth/accedi"); await vedi(a, "Accedi"); await a.waitForTimeout(1500);
  attuale = v2; rotto = null;
  await a.evaluate(() => { location.hash = "#/guida"; });
  ok(await vedi(a, "Prima di partire", 20000) || await vedi(a, /3\. Prima/, 3000), "pezzo sparito dal sito: l'app si ricarica da sola e si apre la pagina chiesta");
  ok(a.caricate === 2, "si e' ricaricata una volta sola", String(a.caricate));
  // un pezzo che manca davvero: niente ricariche a ripetizione
  attuale = v1; rotto = senzaGuida; const c = await telefono(b, "carlo", { serviceWorkers: "block" }); conta(c);
  await c.goto(S + "#/auth/accedi"); await vedi(c, "Accedi");
  for (let i = 0; i < 3; i++) { await c.evaluate(n => { location.hash = n % 2 ? "#/auth/accedi" : "#/guida"; }, i); await c.waitForTimeout(2500); }
  console.log("      errori:", c.errori.join(" / ").slice(0, 300), c.url());
  ok(guida.length > 0 && c.caricate === 2, "pezzo rotto: una ricarica e basta, niente giro infinito", String(c.caricate));
  rotto = null;
  // main.js non arriva: prima per pochi secondi, poi per sempre
  const main = { test: u => /\/main\.\w+\.js$/.test(u) };
  rotto = main; setTimeout(() => { rotto = null; }, 2500);
  const e = await telefono(b, "elena", { serviceWorkers: "block" }); await e.goto(S + "#/auth/registrati");
  ok(await vedi(e, "sto aprendo ScoutSafe", 3000), "avvio a meta': niente pagina bianca"); ok(await vedi(e, "Crea account", 15000), "e l'app si apre da sola appena il file arriva");
  rotto = main; const f = await telefono(b, "fabio"); conta(f); await f.goto(S + "#/auth/registrati");
  ok(await vedi(f, "non riesce ad aprirsi", 30000), "se non arriva mai lo dice"); const c1 = f.caricate; await f.waitForTimeout(2500); ok(c1 === f.caricate && c1 <= 5, "e smette di riprovare", String(f.caricate));
  rotto = null; await f.getByText("Riprova", { exact: true }).click(); ok(await vedi(f, "Crea account", 15000), "«Riprova» la apre"); await Promise.all([e.close(), f.close()]);
  // versione nuova pubblicata mentre l'app si sta ancora salvando sul telefono
  lento = 150; attuale = v1; const d = await telefono(b, "dario"); conta(d); await d.goto(S + "#/auth/accedi", { waitUntil: "commit" });
  await d.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  // si cambia versione a meta' salvataggio
  const salvati = () => d.evaluate(async () => { const m = await (await fetch("ngsw.json?ngsw-bypass")).json(); const l = m.assetGroups.find(g => g.name === "app").urls; let n = 0; for (const u of l) if (await caches.match(u)) n++; return n; }).catch(() => 0);
  let gia = 0; while ((gia = await salvati()) < 20) await d.waitForTimeout(20);
  console.log("      file salvati al cambio di versione:", gia);
  attuale = v2; lento = 20;
  const mancano = () => d.evaluate(async () => { const m = await (await fetch("ngsw.json?ngsw-bypass")).json(); let n = 0; for (const u of m.assetGroups.find(g => g.name === "app").urls) if (!await caches.match(u)) n++; return n; });
  let n = 1, giri = 0; while (n && giri++ < 40) { n = await mancano().catch(() => 1); if (n) await d.waitForTimeout(1000); }
  ok(!n, `la versione nuova si salva tutta da sola (${giri} s)`, `mancano ${n}; ` + (await d.evaluate(() => fetch("ngsw/state").then(r => r.text()))).slice(0, 1500));
  const nuova = [...v2.get("/app/index.html").toString().matchAll(/runtime\.([0-9a-f]{16})/g)][0][1];
  let su2 = false; for (let i = 0; i < 25 && !su2; i++) { su2 = await d.evaluate(h => !!document.querySelector(`script[src*="${h}"]`), nuova).catch(() => false); if (!su2) await d.waitForTimeout(1000); }
  await d.waitForTimeout(4000); ok(su2 && d.caricate <= 2, "e la pagina rimasta a meta' passa alla nuova con una sola ricarica", `versione 2: ${su2}, caricamenti ${d.caricate}`);
  await d.reload(); await d.context().setOffline(true); await d.reload();
  ok(await vedi(d, "Accedi"), "poi si riapre senza rete");
  await d.evaluate(() => { location.hash = "#/guida"; }); ok(await vedi(d, "Prima di partire", 6000) || await vedi(d, /3\. Prima/, 3000), "e si aprono pagine mai aperte prima");
});
