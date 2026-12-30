/** Lettura e scrittura su questo dispositivo che non fanno mai cadere l'app (memoria piena, dati rovinati, navigazione privata). */
export function leggi<T>(chiave: string, altrimenti: T): T {
  try {
    const v = localStorage.getItem(chiave);
    return v === null ? altrimenti : (JSON.parse(v) as T);
  } catch {
    return altrimenti;
  }
}
export function scrivi(chiave: string, valore: unknown): boolean {
  try {
    localStorage.setItem(chiave, JSON.stringify(valore));
    return true;
  } catch {
    return false;
  }
}
export function togli(chiave: string): void {
  try { localStorage.removeItem(chiave); } catch { /* niente da fare */ }
}
export const nuovoId = (): string =>
  crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
