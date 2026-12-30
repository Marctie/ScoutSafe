import { b64u, daB64u } from "./cripto.ts";

const enc = new TextEncoder();
const unisci = (...p: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of p) { out.set(x, i); i += x.length; }
  return out;
};
async function hkdf(ikm: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bytes * 8));
}

/** Cifratura del contenuto (RFC 8291, aes128gcm): Google, Apple e Microsoft consegnano la notifica senza poterla leggere. */
export async function cifra(testo: string, p256dh: string, auth: string): Promise<Uint8Array<ArrayBuffer>> {
  const loro = daB64u(p256dh);
  const nostra = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const pubblica = new Uint8Array((await crypto.subtle.exportKey("raw", nostra.publicKey)) as ArrayBuffer);
  const chiaveLoro = await crypto.subtle.importKey("raw", loro, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const comune = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: chiaveLoro } as never, nostra.privateKey, 256));
  const ikm = await hkdf(comune, daB64u(auth), unisci(enc.encode("WebPush: info\0"), loro, pubblica), 32);
  const sale = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(ikm, sale, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(ikm, sale, enc.encode("Content-Encoding: nonce\0"), 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const corpo = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, unisci(enc.encode(testo), new Uint8Array([2]))));
  return unisci(sale, new Uint8Array([0, 0, 16, 0, pubblica.length]), pubblica, corpo);
}

/** Firma VAPID: prova al servizio push che la notifica arriva da ScoutSafe. */
export async function vapid(endpoint: string, pubblica: string, privata: string, adesso = Date.now()): Promise<string> {
  const punto = daB64u(pubblica);
  const k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: privata, x: b64u(punto.slice(1, 33)), y: b64u(punto.slice(33, 65)) },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const parte = (o: object) => b64u(enc.encode(JSON.stringify(o)));
  const jwt = `${parte({ typ: "JWT", alg: "ES256" })}.${parte({ aud: new URL(endpoint).origin, exp: Math.floor(adesso / 1000) + 12 * 3600, sub: "https://scoutsafe.marcopeluso99.workers.dev" })}`;
  return `vapid t=${jwt}.${b64u(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, enc.encode(jwt)))}, k=${pubblica}`;
}

/** Solo i servizi push veri: il server non deve poter essere usato per chiamare indirizzi qualunque. */
export function endpointValido(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 1000) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.port && !u.username &&
      /(^fcm\.googleapis\.com|(^|\.)(push\.apple\.com|notify\.windows\.com|push\.services\.mozilla\.com))$/.test(u.hostname);
  } catch {
    return false;
  }
}

export type EsitoPush = "ok" | "scaduta" | "riprova" | "rifiutata";
export async function invia(s: { endpoint: string; p256dh: string; auth: string }, contenuto: string, urgente: boolean, chiavi: { pubblica: string; privata: string }): Promise<EsitoPush> {
  let r: Response;
  try {
    r = await fetch(s.endpoint, {
      method: "POST", body: await cifra(contenuto, s.p256dh, s.auth), signal: AbortSignal.timeout(10_000), redirect: "manual",
      headers: {
        authorization: await vapid(s.endpoint, chiavi.pubblica, chiavi.privata), "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream", ttl: "86400", urgency: urgente ? "high" : "normal",
      },
    });
    await r.body?.cancel();
  } catch {
    return "riprova";
  }
  if (r.ok) return "ok";
  if (r.status === 404 || r.status === 410) return "scaduta";
  if (r.status === 429 || r.status >= 500) return "riprova";
  console.error("Push rifiutata:", new URL(s.endpoint).hostname, r.status);
  return "rifiutata";
}
