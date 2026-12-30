import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { b64u, daB64u } from "../src/cripto.ts";
import { endpointValido, vapid } from "../src/push.ts";
import { chiedi, conUscita, env, id, registro, utente } from "./aiuti.ts";

afterEach(() => vi.restoreAllMocks());
const enc = new TextEncoder();

/** Un finto telefono: decifra la notifica con le sue chiavi, come farebbe il browser (RFC 8291). */
async function telefono(nome: string, host = "fcm.googleapis.com") {
  const k = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", k.publicKey)) as ArrayBuffer), auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (ikm: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, n: number) =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  return {
    iscrizione: { endpoint: `https://${host}/send/${nome}-${id()}`, keys: { p256dh: b64u(pub), auth: b64u(auth) } },
    async leggi(corpo: Uint8Array<ArrayBuffer>) {
      const sale = corpo.slice(0, 16), loro = corpo.slice(21, 21 + corpo[20]), dati = corpo.slice(21 + corpo[20]);
      const comune = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", loro, { name: "ECDH", namedCurve: "P-256" }, false, []) } as never, k.privateKey, 256));
      const ikm = await hkdf(comune, auth, new Uint8Array([...enc.encode("WebPush: info\0"), ...pub, ...loro]), 32);
      const cek = await crypto.subtle.importKey("raw", await hkdf(ikm, sale, enc.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
      const chiaro = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: await hkdf(ikm, sale, enc.encode("Content-Encoding: nonce\0"), 12) }, cek, dati));
      expect(chiaro.at(-1)).toBe(2);
      return JSON.parse(new TextDecoder().decode(chiaro.slice(0, -1))).notification;
    },
  };
}
function servizioPush(risposta: (url: string) => number = () => 201) {
  const ricevute: { url: string; h: Headers; corpo: Uint8Array<ArrayBuffer> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (u, i) => {
    ricevute.push({ url: String(u), h: new Headers(i?.headers), corpo: new Uint8Array(i?.body as Uint8Array) });
    return new Response(null, { status: risposta(String(u)) });
  });
  return ricevute;
}
const spedisci = () => runDurableObjectAlarm(registro());

describe("notifiche push", () => {
  it("messaggio in chat: arriva cifrato agli altri (Android e iPhone), non a chi scrive", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    const mio = await telefono("anna"), android = await telefono("bea"), iphone = await telefono("bea2", "web.push.apple.com");
    for (const [t, d] of [[a.token, mio], [b.token, android], [b.token, iphone]] as const) expect((await chiedi("POST", "/push", d.iscrizione, t)).stato).toBe(200);
    const r = servizioPush();
    await chiedi("POST", `/uscite/${gid}`, { id: id(), at: Date.now(), tipo: "messaggio", testo: "Ci vediamo in sede ⛺" }, a.token);
    await spedisci();
    expect(r.map((x) => x.url).sort()).toEqual([android.iscrizione.endpoint, iphone.iscrizione.endpoint].sort());
    for (const d of [android, iphone]) {
      const x = r.find((y) => y.url === d.iscrizione.endpoint)!;
      expect(new TextDecoder().decode(x.corpo)).not.toContain("sede");
      expect(await d.leggi(x.corpo)).toMatchObject({ title: "Uscita di Natale", body: "Anna: Ci vediamo in sede ⛺", data: { onActionClick: { default: { url: `/app/#/tabs/uscite/${gid}` } } } });
      expect(Object.fromEntries(x.h)).toMatchObject({ "content-encoding": "aes128gcm", ttl: "86400", urgency: "normal" });
    }
  });
  it("SOS: urgente e resta sullo schermo", async () => {
    const a = await utente("Anna"), b = await utente("Bea");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    const d = await telefono("b");
    await chiedi("POST", "/push", d.iscrizione, b.token);
    const r = servizioPush();
    await chiedi("POST", `/uscite/${gid}`, { id: id(), at: Date.now(), tipo: "sos", testo: "Caviglia", lat: 1, lng: 1 }, a.token);
    await spedisci();
    expect(r[0].h.get("urgency")).toBe("high");
    expect(await d.leggi(r[0].corpo)).toMatchObject({ title: "🆘 SOS di Anna", requireInteraction: true, body: expect.stringContaining("Caviglia") });
  });
  it("SOS mentre il servizio notifiche non risponde: resta valido e la notifica parte dopo, una volta sola", async () => {
    const a = await utente("Anna"), b = await utente("Bea"), d = await telefono("b");
    const { gid, codice } = await conUscita(a.token);
    await chiedi("POST", "/uscite/entra", { codice }, b.token);
    await chiedi("POST", "/push", d.iscrizione, b.token);
    await spedisci();
    const r = servizioPush(), u = env.USCITE.getByName(gid) as any;
    await (runInDurableObject as any)(u, (o: any) => { const env = o.env; o.vero = env; Object.defineProperty(o, "registro", { configurable: true, get: () => ({ notifica: () => Promise.reject(new Error("giu'")) }) }); });
    const sos = { id: id(), at: Date.now(), tipo: "sos", testo: "Caviglia" };
    expect((await chiedi("POST", `/uscite/${gid}`, sos, a.token)).stato).toBe(200);
    expect((await chiedi("POST", `/uscite/${gid}`, sos, a.token)).stato).toBe(200);
    await (runInDurableObject as any)(u, (o: any) => { delete o.registro; });
    await runDurableObjectAlarm(u);
    await spedisci();
    expect(r).toHaveLength(1);
    expect((await d.leggi(r[0].corpo)).title).toBe("🆘 SOS di Anna");
  });
  it("molti dispositivi: tutti serviti una volta sola, a gruppi di 40", async () => {
    const a = await utente();
    await (runInDurableObject as any)(registro(), async (o: any) => {
      const d = await telefono("tanti");
      for (let i = 0; i < 95; i++) o.sql.exec("INSERT INTO push VALUES (?, ?, ?, ?, ?)", `https://fcm.googleapis.com/t/${i}`, a.uid, d.iscrizione.keys.p256dh, d.iscrizione.keys.auth, i);
    });
    const r = servizioPush();
    await chiedi("POST", "/push/prova", {}, a.token);
    await vi.waitFor(async () => { await spedisci(); expect(r).toHaveLength(95); });
    expect(new Set(r.map((x) => x.url)).size).toBe(95);
  });
  it("cambio password: gli altri telefoni non ricevono piu' nulla", async () => {
    const a = await utente(), d = await telefono("rubato");
    await chiedi("POST", "/push", d.iscrizione, a.token);
    const { d: n } = await chiedi("POST", "/password", { attuale: "password-buona", nuova: "password-nuova" }, a.token);
    expect((await chiedi("POST", "/push/prova", {}, n.token)).stato).toBe(409);
  });
  it("dispositivo disinstallato: tolto; servizio momentaneamente giu': si riprova", async () => {
    const a = await utente();
    const morto = await telefono("morto"), lento = await telefono("lento");
    for (const d of [morto, lento]) await chiedi("POST", "/push", d.iscrizione, a.token);
    let giu = true;
    const r = servizioPush((u) => (u.includes("morto") ? 410 : giu ? 503 : 201));
    expect((await chiedi("POST", "/push/prova", {}, a.token)).d.dispositivi).toBe(2);
    await spedisci();
    expect(r).toHaveLength(2);
    giu = false;
    vi.useFakeTimers({ now: Date.now() + 60_000, toFake: ["Date"] });
    await spedisci();
    vi.useRealTimers();
    expect(r).toHaveLength(3);
    expect((await chiedi("POST", "/push/prova", {}, a.token)).d.dispositivi).toBe(1);
  });
  it("uscendo dall'account il telefono non riceve piu' nulla", async () => {
    const a = await utente(), d = await telefono("x");
    await chiedi("POST", "/push", d.iscrizione, a.token);
    await chiedi("POST", "/uscita-account", { endpoint: d.iscrizione.endpoint }, a.token);
    const b = await chiedi("POST", "/accesso", { email: a.email, password: "password-buona" });
    expect((await chiedi("POST", "/push/prova", {}, b.d.token)).stato).toBe(409);
  });
  it("accetta solo servizi push veri", async () => {
    for (const x of ["https://fcm.googleapis.com/a", "https://web.push.apple.com/a", "https://wns2-am3p.notify.windows.com/w/?token=a", "https://updates.push.services.mozilla.com/a"]) expect(endpointValido(x), x).toBe(true);
    for (const x of ["http://fcm.googleapis.com/a", "https://malvagio.test/a", "https://fcm.googleapis.com.malvagio.test/", "https://xgoogleapis.com/", "https://storage.googleapis.com/a", "https://fcm.googleapis.com:8443/", 7, null]) expect(endpointValido(x), String(x)).toBe(false);
    const a = await utente();
    expect((await chiedi("POST", "/push", { endpoint: "https://malvagio.test/x", keys: {} }, a.token)).stato).toBe(400);
  });
  it("firma VAPID verificabile con la chiave pubblica", async () => {
    const v = await vapid("https://web.push.apple.com/abc", env.VAPID_PUBBLICA, env.VAPID_PRIVATA);
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(v)!;
    const [t, p, f] = jwt.split(".");
    const chiave = await crypto.subtle.importKey("raw", daB64u(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, chiave, daB64u(f), enc.encode(`${t}.${p}`))).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(daB64u(p)))).toMatchObject({ aud: "https://web.push.apple.com", sub: expect.stringContaining("https://") });
  });
});
