// Schermate per la pagina di presentazione: FOTO=cartella node e2e/schermate.mjs
import { campo, creaUscita, foto, giro, nuovaEmail, registra, scheda, scrivi, SITO, tasto, telefono, vedi } from "./base.mjs";
await giro("schermate", async b => {
  const pos = [[41.9301, 13.1512], [41.9325, 13.1534], [41.9288, 13.1490]], nomi = ["Giulia", "Davide", "Sara"];
  const t = await Promise.all(nomi.map((n, i) => telefono(b, n, { geolocation: { latitude: pos[i][0], longitude: pos[i][1], accuracy: 8 } })));
  await Promise.all(t.map((p, i) => registra(p, nomi[i], nuovaEmail("s" + i))));
  const [g, d, s] = t;
  await creaUscita(g, "Formazione capi squadriglia", false, "Base scout, sala grande");
  await g.goto(SITO + "/app/#/tabs/uscite"); await g.waitForTimeout(400);
  await creaUscita(g, "Hike al Monte Autore", true, "Rifugio delle Vedute");
  await tasto(g, "QR e codice").click(); const codice = (await g.locator("ion-modal .codice").innerText()).trim(); await tasto(g, "Chiudi").click();
  for (const p of [d, s]) { await p.goto(SITO + "/app/#/tabs/uscite"); await tasto(p, "Entra con un codice").click(); await p.locator("ion-alert input").fill(codice); await p.locator("ion-alert button").filter({ hasText: "Entra" }).click(); await p.waitForURL(/uscite\/[\w-]{8,}/); }
  for (const p of [g, d]) { await scheda(p, "programma"); await tasto(p, "Condividi dove sono").click(); await vedi(p, /Posizione condivisa/); }
  await g.waitForTimeout(4500); await g.evaluate(async () => { for (const c of document.querySelectorAll("ion-content")) await c.scrollToTop?.(0); }); await foto(g, "piano");
  for (const p of t) await scheda(p, "chat");
  const dico = async (p, x) => { await scrivi(p, x); await g.waitForTimeout(900); };
  await dico(g, "Zaino leggero, si sale presto"); await dico(d, "Porto io il fornello e il gas"); await dico(s, "Al bivio delle Vedute teniamo la destra?"); await dico(g, "Sì, segnavia bianco e rosso fino alla sella"); await dico(d, "Perfetto, alle 8 davanti alla sede");
  await g.evaluate(() => document.activeElement?.blur()); await foto(g, "chat");
  await scheda(g, "persone"); await tasto(g, "Fai l'appello").click(); await g.locator("ion-alert button").filter({ hasText: "Avvia" }).click(); await scheda(d, "programma"); await tasto(d, "Ci sono!").click(); await g.waitForTimeout(3500); await foto(g, "persone");
  await g.goto(SITO + "/app/#/tabs/uscite"); await g.waitForTimeout(500); await foto(g, "uscite");
  await g.goto(SITO + "/app/#/tabs/setup"); await campo(g, "nome").fill("Campo Monte Livata"); await tasto(g, "Usa la mia posizione").click(); await vedi(g, /Posizione trovata/); await tasto(g, "Salva campo").click(); await g.waitForTimeout(500);
  await g.goto(SITO + "/app/#/tabs/risks"); await tasto(g, /[Aa]nalizza/).click(); await vedi(g, /Open-Meteo/, 25000); await g.waitForTimeout(3000); await foto(g, "rischi-sito");
});
