import { campo, foto, giro, nuovaEmail, ok, PASSWORD, registra, SITO, tasto, telefono, vedi } from "./base.mjs";
await giro("1 account", async b => {
  const p = await telefono(b, "anna");
  await p.goto(SITO + "/app/");
  await p.waitForURL(/auth\/login/); ok(true, "senza account si finisce all'accesso");
  await foto(p, "accesso");
  for (const v of ["setup", "report", "uscite", "profile"]) { await p.goto(`${SITO}/app/#/tabs/${v}`); await p.waitForTimeout(250); if (!/auth\/login/.test(p.url())) ok(false, "pagina protetta: " + v, p.url()); }
  ok(true, "pagine protette");
  await p.goto(SITO + "/app/#/auth/registrati"); await tasto(p, "Crea account").click();
  ok(await vedi(p, /almeno 2 lettere/), "registrazione vuota rifiutata");
  await foto(p, "registrazione");
  const email = nuovaEmail("a"), codice = await registra(p, "Anna B.", email);
  ok(/^([A-Z2-9]{4}-){3}[A-Z2-9]{4}$/.test(codice), "codice di recupero mostrato");
  ok(await vedi(p, "Nessuna uscita"), "dopo la registrazione si e' dentro");
  await p.reload(); ok(await vedi(p, "Nessuna uscita"), "resta l'accesso dopo la ricarica");
  await p.goto(SITO + "/app/#/tabs/profile"); ok(await vedi(p, "Anna B."), "profilo"); await foto(p, "profilo");
  await tasto(p, /^Esci$/).click(); await p.locator("ion-alert button").filter({ hasText: "Esci" }).click();
  await p.waitForURL(/auth\/login/); ok(true, "uscita");
  await p.goto(SITO + "/app/#/tabs/profile"); await p.waitForURL(/auth\/login/); ok(true, "dopo l'uscita niente accesso");
  const entra = async (e, pw) => { await campo(p, "email").fill(e); await campo(p, "password").fill(pw); await tasto(p, "Accedi").click(); };
  await entra(email, "sbagliata-123"); ok(await vedi(p, /non corrette/), "password sbagliata rifiutata");
  await entra("nessuno@example.com", PASSWORD); ok(await vedi(p, /non corrette/), "account inesistente: stesso messaggio");
  await entra(email.toUpperCase(), PASSWORD); await p.waitForURL(/tabs/); ok(true, "rientro (email maiuscola)");
  // cambio password
  await p.goto(SITO + "/app/#/tabs/profile"); await p.locator("ion-item:visible").filter({ hasText: "Cambia password" }).click();
  await p.locator("ion-alert input").nth(0).fill(PASSWORD); await p.locator("ion-alert input").nth(1).fill("nuova-tenda-77"); await p.locator("ion-alert button").filter({ hasText: "Conferma" }).click();
  ok(await vedi(p, "Password cambiata"), "cambio password");
  // recupero da un altro telefono
  const q = await telefono(b, "anna2");
  await q.goto(SITO + "/app/#/auth/recupera");
  const nomi = await q.locator("ion-input").evaluateAll(x => x.map(i => i.getAttribute("name")));
  await campo(q, "email").fill(email); await campo(q, nomi.find(n => /cod/.test(n))).fill(codice.toLowerCase()); await campo(q, nomi.find(n => /pass/.test(n))).fill("terza-tenda-88");
  await q.locator("ion-button[type=submit]:visible").click();
  ok((await q.locator("#codice-recupero").innerText()) !== codice, "recupero con il codice: codice nuovo");
  await p.goto(SITO + "/app/#/tabs/uscite"); await p.reload(); ok(await vedi(p, /Accesso scaduto/), "il vecchio dispositivo e' avvisato");
  await q.locator("ion-checkbox:visible").first().click(); await tasto(q, "Continua").click(); await q.waitForURL(/tabs/);
  await q.goto(SITO + "/app/#/tabs/profile"); await q.locator("ion-item:visible").filter({ hasText: "Elimina l'account" }).click();
  await q.locator("ion-alert input").fill("terza-tenda-88"); await q.locator("ion-alert button").filter({ hasText: "Elimina" }).click();
  await q.waitForURL(/auth\/login/); ok(true, "account eliminato");
  await campo(q, "email").fill(email); await campo(q, "password").fill("terza-tenda-88"); await tasto(q, "Accedi").click(); ok(await vedi(q, /non corrette/), "account eliminato non rientra");
  ok(!p.errori.length && !q.errori.length, "nessun errore in console", [...p.errori, ...q.errori].join(" | ").slice(0, 900));
});
