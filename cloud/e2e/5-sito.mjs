import { foto, FOTO, giro, ok, SITO, telefono } from "./base.mjs";
await giro("5 sito", async b => {
  const UA = { ios: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1", android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36" };
  for (const [chi, w] of [["android", 360], ["ios", 390]]) {
    const p = await telefono(b, chi, { userAgent: UA[chi], viewport: { width: w, height: 800 } });
    await p.goto(SITO + "/"); await p.waitForTimeout(400);
    ok(await p.locator("#p-" + chi).isVisible() && await p.locator("[role=tabpanel]:visible").count() === 1, chi + ": istruzioni giuste da sole");
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), chi + ": niente scorrimento laterale");
    await p.locator("#t-pc").click(); ok(await p.locator("#p-pc").isVisible(), "si cambia dispositivo"); await p.locator("#t-" + chi).click();
    for (const i of await p.locator("img").all()) await i.scrollIntoViewIfNeeded();
    ok(await p.waitForFunction(() => [...document.images].every(i => i.naturalWidth > 0), null, { timeout: 10000 }).then(() => true, () => false), "immagini presenti");
    await p.evaluate(() => scrollTo(0, 0)); if (FOTO) await p.screenshot({ path: `${FOTO}/sito-${chi}.png`, fullPage: true });
    const link = [...new Set(await p.locator("a[href^='/']").evaluateAll(x => x.map(a => a.href)))];
    for (const l of link) { const r = await p.request.get(l); ok(r.ok(), "link " + new URL(l).pathname); }
    ok(!p.errori.length, "nessun errore in console", p.errori.join(" | "));
    // app su iPhone dentro Safari: deve spiegare che prima va installata
    if (chi === "ios") { await p.goto(SITO + "/app/#/guida"); await p.waitForTimeout(800); ok(await p.getByText("Prima installa l'app (punto 1)").isVisible(), "iPhone in Safari: notifiche dopo l'installazione"); ok(await p.getByText("Aggiungi alla schermata Home").first().isVisible(), "guida iPhone"); await foto(p, "guida-ios"); }
  }
  const d = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await d.goto(SITO + "/"); if (FOTO) await d.screenshot({ path: `${FOTO}/sito-pc.png`, fullPage: true });
  ok((await d.request.get(SITO + "/niente")).status() === 404, "404");
  const m = await (await d.request.get(SITO + "/app/manifest.webmanifest")).json(); for (const i of m.icons) ok((await d.request.get(SITO + "/app/" + i.src)).ok(), "icona " + i.src);
});
