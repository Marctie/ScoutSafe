const enc = new TextEncoder();
export const b64u = (b: ArrayBuffer | Uint8Array): string =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const daB64u = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const casuale = (n: number): string => b64u(crypto.getRandomValues(new Uint8Array(n)));
export const impronta = async (s: string): Promise<string> => b64u(await crypto.subtle.digest("SHA-256", enc.encode(s)));

/** PBKDF2-SHA512, 3 passaggi da 100.000 (il massimo per chiamata sui Worker): sopra i 210.000 consigliati da OWASP. */
const PASSAGGI = 3, ITERAZIONI = 100_000;
async function deriva(segreto: string, sale: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  let materia: Uint8Array<ArrayBuffer> = enc.encode(segreto.normalize("NFKC"));
  for (let i = 0; i < PASSAGGI; i++) {
    const k = await crypto.subtle.importKey("raw", materia, "PBKDF2", false, ["deriveBits"]);
    materia = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-512", salt: sale, iterations: ITERAZIONI }, k, 512));
  }
  return materia;
}
export async function cifraPassword(segreto: string): Promise<string> {
  const sale = crypto.getRandomValues(new Uint8Array(16));
  return `v1.${b64u(sale)}.${b64u(await deriva(segreto, sale))}`;
}
const FINTA = `v1.${b64u(new Uint8Array(16))}.${b64u(new Uint8Array(64))}`;
/** Con `salvata` nulla fa lo stesso lavoro: dal tempo di risposta non si capisce se l'account esiste. */
export async function verificaPassword(segreto: string, salvata: string | null): Promise<boolean> {
  const [, sale, atteso] = (salvata ?? FINTA).split(".");
  const uguali = crypto.subtle.timingSafeEqual(await deriva(segreto, daB64u(sale)), daB64u(atteso));
  return uguali && salvata !== null;
}
