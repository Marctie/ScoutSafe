import { campo, creaUscita, foto, giro, nuovaEmail, ok, registra, scheda, scrivi, SITO, swPronto, tasto, telefono, vedi } from "./base.mjs";
await giro("2 gruppo", async b => {
  const [a, c] = await Promise.all([telefono(b, "anna"), telefono(b, "carlo", { geolocation: { latitude: 41.9345, longitude: 13.158, accuracy: 12 } })]);
  await Promise.all([registra(a, "Anna", nuovaEmail("a")), registra(c, "Carlo", nuovaEmail("c"))]);
  const gid = await creaUscita(a, "Uscita di Pasqua"); ok(await vedi(a, "Rifugio di prova"), "uscita creata");
  await tasto(a, "QR e codice").click(); const codice = (await a.locator("ion-modal .codice").innerText()).trim(); ok(/^\w{4}-\w{4}$/.test(codice), "codice invito"); await foto(a, "invito"); await tasto(a, "Chiudi").click();
  // ingresso con codice
  await c.goto(SITO + "/app/#/tabs/uscite"); await tasto(c, "Entra con un codice").click();
  await c.locator("ion-alert input").fill("ZZZZ-9999"); await c.locator("ion-alert button").filter({ hasText: "Entra" }).click(); ok(await vedi(c, /Nessuna uscita con questo codice|non valido/), "codice sbagliato rifiutato");
  await c.waitForTimeout(600); await tasto(c, "Entra con un codice").click(); await c.locator("ion-alert input").fill(codice.toLowerCase()); await c.locator("ion-alert button").filter({ hasText: "Entra" }).click();
  await c.waitForURL(new RegExp(gid)); ok(true, "Carlo entra con il codice");
  // chat dal vivo
  await scheda(a, "chat"); await scheda(c, "chat"); await a.waitForTimeout(1500);
  const t0 = Date.now(); await scrivi(a, "Ci vediamo alle 9!"); ok(await vedi(c, "Ci vediamo alle 9!", 5000), "messaggio dal vivo in " + (Date.now() - t0) + " ms");
  await scrivi(c, "<img src=x onerror=alert(1)> arrivo"); ok(await vedi(a, "<img src=x onerror=alert(1)> arrivo", 5000), "il testo HTML resta testo");
  // senza rete: coda, ricarica, ritorno
  await swPronto(c); await scheda(c, "chat");
  await c.context().setOffline(true); await c.waitForTimeout(300);
  ok(await vedi(c, /[Ss]enza rete|Nessuna rete|rete assente/i), "barra 'senza rete'");
  await scrivi(c, "Scritto nel bosco 1"); await scrivi(c, "Scritto nel bosco 2");
  await c.reload(); ok(await vedi(c, /Piano/), "l'app si riapre senza rete"); await scheda(c, "chat");
  ok(await vedi(c, "Scritto nel bosco 2") && await vedi(c, /in attesa/), "messaggi ancora in attesa dopo la ricarica"); await foto(c, "chat-offline");
  await scrivi(a, "Tutto bene?");
  await c.context().setOffline(false);
  ok(await vedi(a, "Scritto nel bosco 2", 20000), "al ritorno della rete partono da soli"); ok(await vedi(c, "Tutto bene?", 15000), "e arrivano quelli degli altri");
  await a.waitForTimeout(1500);
  for (const p of [a, c]) { const n = await p.locator(".fumetto:visible").allInnerTexts(); ok(n.filter(x => x.includes("Scritto nel bosco 1")).length === 1, p.chi + ": nessun doppione", JSON.stringify(n)); }
  // posizione e appello
  await scheda(c, "programma"); await tasto(c, "Condividi dove sono").click(); ok(await vedi(c, /Posizione condivisa/), "posizione condivisa");
  await scheda(a, "persone"); ok(await vedi(a, /📍/), "Anna la vede");
  await tasto(a, "Fai l'appello").click(); await a.locator("ion-alert button").filter({ hasText: "Avvia" }).click();
  await tasto(c, "Ci sono!").click(); ok(await vedi(a, "Ci siete tutti!"), "appello completo");
  // zaino
  await scheda(a, "materiale"); await campo(a, "voce").fill("Mazza e pali"); await a.locator("ion-button[type=submit]:visible").click();
  await scheda(c, "materiale"); await c.locator("ion-checkbox:visible").filter({ hasText: "Mazza e pali" }).click(); ok(await vedi(a, "Mazza e pali · Carlo", 6000) || /Mazza e pali[\s·]*Carlo/.test(await a.locator("ion-checkbox:visible").filter({ hasText: "Mazza" }).innerText()), "zaino condiviso"); await foto(a, "zaino");
  // SOS con e senza rete
  await c.locator("#sos:visible").click(); await c.locator("ion-alert input").fill("Caviglia"); await c.locator("ion-alert button").filter({ hasText: "LANCIA SOS" }).click();
  ok(await vedi(c, /Inviato al gruppo/), "SOS inviato e confermato"); await scheda(a, "programma"); ok(await vedi(a, /SOS di Carlo/), "Anna vede l'SOS"); await foto(a, "sos");
  await tasto(a, "Risolto").click(); await a.waitForTimeout(900);
  await c.context().setOffline(true); await c.waitForTimeout(300); await c.locator("#sos:visible").click(); await c.locator("ion-alert button").filter({ hasText: "LANCIA SOS" }).click();
  ok(await vedi(c, /NON ancora inviato/), "SOS senza rete: detto chiaramente"); ok(await tasto(c, /SMS a/).isVisible(), "con SMS pronto"); await foto(c, "sos-offline");
  await c.context().setOffline(false); ok(await vedi(c, /Inviato al gruppo/, 20000), "SOS parte al ritorno della rete");
  // rimozione
  await scheda(a, "persone"); await a.locator("ion-item:visible").filter({ hasText: "Carlo" }).click(); await a.locator("ion-action-sheet button").filter({ hasText: "Togli" }).click(); await a.locator("ion-alert button").filter({ hasText: "Togli" }).click();
  ok(await vedi(c, /non ne fai parte|Non fai più parte/), "chi viene tolto non vede piu' niente");
  await scheda(a, "programma"); await tasto(a, "Siamo rientrati tutti").click(); await a.locator("ion-alert button").filter({ hasText: "Sì, tutti" }).click(); ok(await vedi(a, /Rientrati tutti,/), "rientro confermato");
  await tasto(a, "Lascia l'uscita").click(); await a.locator("ion-alert button").filter({ hasText: "Lascia" }).click(); await a.waitForURL(/tabs\/uscite$/); ok(await vedi(a, "Nessuna uscita"), "uscita lasciata");
  ok(!a.errori.length && !c.errori.length, "nessun errore in console", [...a.errori, ...c.errori].join(" | ").slice(0, 900));
});
