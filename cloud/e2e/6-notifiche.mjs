// Notifiche vere, con il servizio push del browser: solo sul sito pubblicato (SITO=https://...).
import { chromium } from "playwright-core";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { creaUscita, giro, nuovaEmail, ok, registra, scheda, SITO, swPronto, tasto, telefono, vedi } from "./base.mjs";
await giro("6 notifiche", async b => {
  const dir = mkdtempSync(join(tmpdir(), "scoutsafe-push-"));
  const ctx = await chromium.launchPersistentContext(dir, { executablePath: "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", viewport: { width: 390, height: 844 }, permissions: ["notifications", "geolocation"], geolocation: { latitude: 41.93, longitude: 13.15 }, args: ["--no-first-run"] });
  try {
    const a = ctx.pages()[0]; a.setDefaultTimeout(20000); a.errori = [];
    await registra(a, "Anna", nuovaEmail("push")); await swPronto(a);
    await a.goto(SITO + "/app/#/guida"); await tasto(a, "Attiva le notifiche").click();
    const attive = await vedi(a, "✅ Attive.", 25000); ok(attive, "iscrizione al servizio push vero", (await a.locator("ion-toast").allInnerTexts()).join()); if (!attive) return;
    const avvisi = () => a.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => [n.title, n.body]));
    const aspetta = async re => { for (let i = 0; i < 40; i++) { const x = (await avvisi()).find(n => re.test(n.join(" "))); if (x) return x.join(" | "); await a.waitForTimeout(500); } return null; };
    let t = Date.now(); await tasto(a, "Mandami una prova").click(); let r = await aspetta(/Le notifiche funzionano/); ok(r, `notifica di prova arrivata in ${Date.now() - t} ms`, String(await avvisi()));
    const gid = await creaUscita(a, "Uscita con notifiche"); await tasto(a, "QR e codice").click(); const codice = (await a.locator("ion-modal .codice").innerText()).trim(); await tasto(a, "Chiudi").click(); await a.goto(SITO + "/app/#/tabs/profile");
    const c = await telefono(b, "carlo"); await registra(c, "Carlo", nuovaEmail("push2")); await tasto(c, "Entra con un codice").click(); await c.locator("ion-alert input").fill(codice); await c.locator("ion-alert button").filter({ hasText: "Entra" }).click(); await c.waitForURL(new RegExp(gid));
    ok(await aspetta(/Carlo si è unito/), "notifica: nuovo partecipante");
    await c.locator("#sos:visible").click(); await c.locator("ion-alert input").fill("Prova tecnica"); t = Date.now(); await c.locator("ion-alert button").filter({ hasText: "LANCIA SOS" }).click(); r = await aspetta(/SOS di Carlo/); ok(r, `notifica SOS in ${Date.now() - t} ms: ${r}`);
    await scheda(c, "programma"); ok(await vedi(c, /Inviato al gruppo/), "confermato a chi lancia");
  } finally { await ctx.close(); rmSync(dir, { recursive: true, force: true }); }
});
