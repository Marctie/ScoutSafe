import { campo, creaUscita, daFoto, decodifica, foto, giro, mostrato, nuovaEmail, ok, registra, rispondi, scheda, scrivi, SITO, swPronto, tasto, telefono, vedi } from "./base.mjs";
await giro("3 senza rete", async b => {
  const [a, c] = await Promise.all([telefono(b, "anna"), telefono(b, "carlo")]);
  await Promise.all([registra(a, "Anna", nuovaEmail("a")), registra(c, "Carlo", nuovaEmail("c"))]);
  await Promise.all([swPronto(a), swPronto(c)]);
  for (const p of [a, c]) await p.context().setOffline(true);
  ok(await a.evaluate(() => fetch("/api/salute").then(r => r.status === 504, () => true)), "la rete e' davvero staccata");
  await a.reload(); ok(await vedi(a, "Nessuna uscita"), "avvio a freddo senza rete");
  for (const [v, t] of [["setup", "Il mio campo"], ["risks", "Rischi ambientali"], ["knots", "Consiglio nodi"], ["report", "Rapporto sicurezza"], ["history", "Storico"], ["profile", "Profilo"], ["uscite/nuova", "Nuova uscita"]]) { await a.goto(`${SITO}/app/#/tabs/${v}`); ok(await vedi(a, t, 6000), "senza rete si apre " + v); }
  await a.goto(SITO + "/app/#/guida"); ok(await vedi(a, "Prima di partire", 6000) || await vedi(a, /3\. Prima/), "guida senza rete");
  const m = await a.context().newPage(); await m.goto(SITO + "/app/assets/manuale-utente.html").catch(() => 0); ok(await vedi(m, "ScoutSafe: manuale", 5000), "manuale senza rete"); await m.close();
  // uscita creata, invito QR, ingresso e chat tutto senza rete
  await creaUscita(a, "Hike senza rete"); ok(await vedi(a, /salvata sul telefono/), "uscita creata senza rete");
  await tasto(a, "QR e codice").click(); const invito = await mostrato(a); const letto = await decodifica(a, invito); ok(/#\/invito\/\w{8}\?d=/.test(letto ?? ""), `QR invito leggibile (${letto?.length} caratteri)`); await tasto(a, "Chiudi").click();
  await c.goto(SITO + "/app/#/tabs/uscite"); await c.evaluate(s => { window.__qr = s; }, invito); await tasto(c, "Inquadra un QR").click(); await daFoto(c, invito);
  ok(await vedi(c, "Hike senza rete", 15000), "la fotocamera legge l'invito"); await foto(c, "invito-qr"); await tasto(c, "Partecipa").click(); await c.waitForURL(/uscite\/[\w-]{8,}/); ok(true, "Carlo entra senza rete");
  await scheda(a, "chat"); await scrivi(a, "Bivio a destra"); await scrivi(a, "Perché piove 🌧️");
  await a.locator("form.scrivi ion-button[fill=clear]:visible").click(); await a.locator("ion-action-sheet button").filter({ hasText: "Mostra i miei" }).click(); const msg = await mostrato(a); await foto(a, "passaparola");
  await scheda(c, "chat"); await c.evaluate(s => { window.__qr = s; }, msg); await c.locator("form.scrivi ion-button[fill=clear]:visible").click(); await c.locator("ion-action-sheet button").filter({ hasText: "Leggi quelli" }).click(); await daFoto(c, msg);
  ok(await vedi(c, "Perché piove 🌧️", 15000) && await vedi(c, /via QR/), "messaggi passati con il QR"); await foto(c, "chat-qr");
  await tasto(a, "Chiudi").click();
  // prima torna la rete a Carlo: l'uscita ancora non esiste sul server
  await c.context().setOffline(false); await c.waitForTimeout(2500); ok(await vedi(c, "Bivio a destra"), "Carlo torna in rete per primo: non perde nulla");
  await a.context().setOffline(false); await a.waitForTimeout(2500);
  await c.reload(); await scheda(c, "chat"); await scrivi(c, "Ricevuto");
  ok(await vedi(a, "Ricevuto", 30000), "tutto sincronizzato fra i due"); await c.waitForTimeout(1000);
  ok((await c.locator(".fumetto:visible").filter({ hasText: "Bivio a destra" }).count()) === 1 && !(await c.locator(".fumetto:visible").filter({ hasText: "via QR" }).count()), "nessun doppione tra QR e server");
  // rete finta (pagina di accesso di un Wi-Fi pubblico)
  await rispondi(a, { status: 200, contentType: "text/html", body: "<html>Accedi al Wi-Fi</html>" });
  await scrivi(a, "Con il Wi-Fi finto"); await a.waitForTimeout(1500); ok(await vedi(a, /in attesa/), "Wi-Fi con pagina di accesso: il messaggio aspetta");
  await rispondi(a, { status: 503, contentType: "application/json", body: '{"codice":"x","messaggio":"giu"}' }); await scrivi(a, "Server giu"); await a.waitForTimeout(1500); ok(await vedi(a, "Server giu"), "server guasto: resta in coda");
  await rispondi(a, null); await a.evaluate(() => dispatchEvent(new Event("online"))); ok(await vedi(c, "Server giu", 30000), "poi arriva tutto");
  ok(!a.errori.length && !c.errori.length, "nessun errore in console", [...a.errori, ...c.errori].join(" | ").slice(0, 900));
});
