import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium, devices, webkit } from "playwright-core";

const jsQR = createRequire(join(import.meta.dirname, "../../package.json"))("jsqr").default ?? createRequire(join(import.meta.dirname, "../../package.json"))("jsqr");
export const SITO = process.env.SITO ?? "http://localhost:4280";
/** MOTORE=webkit: motore di Safari con un finto iPhone. Prima: npx playwright-core install webkit */
export const IPHONE = process.env.MOTORE === "webkit";
export const FOTO = process.env.FOTO; // cartella per le schermate
export const PASSWORD = "bosco-e-tenda-42";
let falliti = 0, passati = 0;
const creati = []; // account di prova, cancellati alla fine
export function ok(v, cosa, extra = "") { if (v) { passati++; console.log("  ok  " + cosa); } else { falliti++; process.exitCode = 1; console.log("  NO  " + cosa + (extra ? "  -> " + extra : "")); } }
export async function giro(nome, f) {
  console.log("== " + nome);
  const browser = IPHONE ? await webkit.launch() : await chromium.launch({ executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", args: ["--no-first-run"] });
  try { await f(browser); } catch (e) { ok(false, nome + " interrotto", String(e.stack).split("\n").slice(0, 12).join("\n")); for (const c of browser.contexts()) for (const p of c.pages()) { if (FOTO) await p.screenshot({ path: `${FOTO}/errore-${nome.split(" ")[0]}-${Math.random().toString(36).slice(2, 6)}.png` }).catch(() => 0); console.log("     era su", p.url()); } }
  finally {
    await browser.close();
    for (const t of creati) await fetch(SITO + "/api/account", { method: "DELETE", headers: { authorization: `Bearer ${t}`, "content-type": "application/json" }, body: JSON.stringify({ password: PASSWORD }) }).catch(() => 0);
  }
  console.log(`== ${nome}: ${passati} ok, ${falliti} no`);
  process.exit(falliti ? 1 : 0);
}
/** Un telefono: contesto separato, GPS finto, fotocamera finta che inquadra window.__qr. */
export async function telefono(browser, chi, extra = {}) {
  const ctx = await browser.newContext({ ...(IPHONE ? devices["iPhone 15"] : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), locale: "it-IT", timezoneId: "Europe/Rome",
    geolocation: { latitude: 41.9301, longitude: 13.1512, accuracy: 9 }, permissions: ["geolocation"], ...extra });
  await ctx.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "canShare", { value: undefined }); // niente pannello Condividi: si scarica
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {} }); // WebKit su Windows non ha fotocamera
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas"); c.width = c.height = 760;
      const g = c.getContext("2d"), i = new Image(); i.src = window.__qr;
      await i.decode();
      const t = setInterval(() => { g.fillStyle = "#fff"; g.fillRect(0, 0, 760, 760); g.drawImage(i, 20, 20, 720, 720); }, 60);
      setTimeout(() => clearInterval(t), 20000);
      return c.captureStream(15);
    };
  });
  const p = await ctx.newPage();
  p.errori = [];
  p.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR|WebSocket|Context is stopped/.test(m.text())) p.errori.push(m.text()); });
  p.on("pageerror", e => p.errori.push("pageerror " + e.message));
  p.chi = chi;
  p.setDefaultTimeout(12000); p.setDefaultNavigationTimeout(30000);
  return p;
}
export const campo = (p, nome) => p.locator(`[name=${nome}] input:visible, [name=${nome}] textarea:visible`).first();
export const tasto = (p, testo) => p.locator("ion-button:visible, button:visible").filter({ hasText: testo }).first();
export const vedi = (p, testo, tempo = 12000) => p.locator(":visible").getByText(testo).first().waitFor({ timeout: tempo }).then(() => true, () => false);
export const testo = p => p.locator(".ion-page:not(.ion-page-hidden)").last().innerText();
export async function registra(p, nome, email) {
  await p.goto(SITO + "/app/#/auth/registrati");
  await campo(p, "nome").waitFor(); await p.waitForTimeout(600); // una persona non scrive nel primo istante
  await campo(p, "nome").fill(nome); await campo(p, "email").fill(email); await campo(p, "password").fill(PASSWORD);
  await p.locator("ion-checkbox:visible").first().tap(); // tocchi, non clic: con il mouse Ionic sposta la pagina tra «premi» e «rilasci»
  await tasto(p, "Crea account").tap();
  const codice = await p.locator("#codice-recupero").innerText({ timeout: 30000 });
  await p.locator("ion-checkbox:visible").first().click();
  await tasto(p, "Continua").click();
  await p.waitForURL(/#\/(tabs|invito)/);
  creati.push(await p.evaluate(() => JSON.parse(localStorage.getItem("scoutsafe_accesso")).token));
  return codice;
}
export async function swPronto(p) {
  // stesso controllo che vede l'utente, poi verifica indipendente che ogni file sia davvero in memoria
  await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  for (let i = 0; i < 80; i++) {
    const mancano = await p.evaluate(async () => { const l = JSON.parse(localStorage.getItem("scoutsafe_scorta") ?? "[]"); let n = l.length ? 0 : 1; for (const u of l) if (!await caches.match(u)) n++; return n; });
    if (!mancano) { await p.reload(); return; }
    await p.waitForTimeout(500);
  }
  throw new Error("l'app non si e' salvata tutta: " + JSON.stringify(await p.evaluate(async () => ({ mancano: (await Promise.all((await (await fetch("ngsw.json?ngsw-bypass")).json()).assetGroups.find(g => g.name === "app").urls.map(async u => (await caches.match(u)) ? "" : u))).filter(Boolean).slice(0, 5), memorie: (await caches.keys()).length }))));
}
export async function creaUscita(p, nome, punto = true, dest = "Rifugio di prova") {
  await p.goto(SITO + "/app/#/tabs/uscite/nuova");
  await campo(p, "nome").waitFor(); await p.waitForTimeout(600);
  await campo(p, "nome").fill(nome); await campo(p, "dest").fill(dest);
  if (punto) { await tasto(p, "Sono già qui").click(); await p.waitForTimeout(700); }
  await campo(p, "luogo").fill("Davanti alla sede"); await campo(p, "chi").fill("Casa"); await campo(p, "tel").fill("+39 06 0000000");
  await tasto(p, "Crea l'uscita").click();
  await p.waitForURL(/uscite\/[\w-]{8,}$/);
  return p.url().split("/").pop();
}
export const scheda = (p, n) => p.locator(`ion-segment-button[value=${n}]:visible`).click();
export async function scrivi(p, t) { await campo(p, "testo").fill(t); await p.locator("form.scrivi ion-button[type=submit]:visible").click(); }
export async function mostrato(p) { const i = p.locator("ion-modal img.qr"); await i.waitFor(); await p.waitForFunction(() => document.querySelector("ion-modal img.qr")?.complete); return i.getAttribute("src"); }
export async function decodifica(p, src) {
  const { d, w } = await p.evaluate(async s => { const i = new Image(); i.src = s; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"); g.drawImage(i, 0, 0); return { w: i.width, d: Array.from(g.getImageData(0, 0, i.width, i.height).data) }; }, src);
  return jsQR(Uint8ClampedArray.from(d), w, d.length / 4 / w)?.data ?? null;
}
export async function foto(p, nome) { if (FOTO) { await p.waitForTimeout(700); await p.screenshot({ path: `${FOTO}/${nome}.png` }); } }
export const nuovaEmail = n => `prova-${n}-${Date.now().toString(36)}@example.com`;
/** Dopo aver aperto il lettore: su WebKit per Windows non c'e' video, si usa «Usa una foto del QR». */
export async function daFoto(p, src) { if (IPHONE) await p.locator("app-lettore-qr input[type=file]").setInputFiles({ name: "qr.png", mimeType: "image/png", buffer: Buffer.from(src.split(",")[1], "base64") }); }
/** Il server risponde cosi' (null = torna normale). WebKit non sa intercettare le richieste se c'e' un service worker: si sostituisce fetch. */
export async function rispondi(p, r) {
  if (!IPHONE) { await p.context().unroute("**/api/**"); if (r) await p.context().route("**/api/**", x => x.fulfill(r)); return; }
  await p.evaluate(r => { window.__fetch ??= window.fetch; window.fetch = r ? (u, o) => (String(u).includes("/api/") ? Promise.resolve(new Response(r.body, { status: r.status, headers: { "content-type": r.contentType } })) : window.__fetch(u, o)) : window.__fetch; }, r);
}
