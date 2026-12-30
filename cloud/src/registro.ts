import { DurableObject } from "cloudflare:workers";
import { codiceValido } from "../../src/app/uscite/logica.ts";
import { casuale, cifraPassword, impronta, verificaPassword } from "./cripto.ts";
import { endpointValido, invia } from "./push.ts";
import { type Avviso, type Env, ErroreApi, esito, type EventoApp, type Origine, type Utente } from "./tipi.ts";

const MIN = 60_000, ORA = 60 * MIN, GIORNO = 24 * ORA;
const SESSIONE = 180 * GIORNO; // lunga: in campo senza rete non si deve restare fuori
const PER_GIRO = 40; // il piano gratuito ammette 50 chiamate esterne per esecuzione
const EMAIL = /^[^\s@<>"']{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}$/;
const iso = (ms: number) => new Date(ms).toISOString();
export const normalizzaEmail = (e: unknown): string => (typeof e === "string" ? e.trim().toLowerCase() : "");

type Riga = Record<string, SqlStorageValue>;

/** Dal telefono si accettano solo questi: gli altri (SOS, messaggi, accessi…) li scrive il server quando succedono davvero. */
const SENZA_ACCOUNT = ["app_aperta", "app_ripresa", "app_installata", "guida_aperta", "notifiche_permesso"];
const DAL_TELEFONO = new Set([...SENZA_ACCOUNT, "gps_permesso", "gps_rilevato", "gps_fallito", "campo_salvato", "nodi_cercati", "rischi_analizzati", "rischi_falliti", "rapporto_salvato",
  "pdf_esportato", "sessione_eliminata", "storico_svuotato", "backup_esportato", "backup_importato", "backup_non_valido", "invito_condiviso", "uscita_qr_letta", "messaggi_qr_mostrati",
  "messaggi_qr_letti", "sincronizzato"]);
/** Eventi: solo numeri, si'/no e parole brevi. Errori: testo tecnico accorciato. */
function ripulisci(e: EventoApp): Record<string, unknown> {
  const errore = e.tipo === "error", d = e.dettagli && typeof e.dettagli === "object" && !Array.isArray(e.dettagli) ? e.dettagli : {};
  return Object.fromEntries(Object.entries(d).slice(0, 8).filter(([k, v]) => /^[a-z_]{1,20}$/.test(k) && (typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && (errore || /^[\w-]{1,30}$/.test(v)))))
    .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 600) : v]));
}

/** Account, sessioni, notifiche push e coda di tracciamento per il bot Telegram. Ne esiste uno solo ("main"). */
export class Registro extends DurableObject<Env> {
  private readonly sql: SqlStorage;
  private readonly finestre = new Map<string, { n: number; fino: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS utenti (uid TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, password TEXT NOT NULL,
        recupero TEXT NOT NULL, creato INTEGER NOT NULL, accesso INTEGER);
      CREATE TABLE IF NOT EXISTS sessioni (impronta TEXT PRIMARY KEY, uid TEXT NOT NULL, usata INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessioni_uid ON sessioni (uid);
      CREATE TABLE IF NOT EXISTS limiti (chiave TEXT PRIMARY KEY, n INTEGER NOT NULL, fino INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS appartenenze (uid TEXT NOT NULL, gid TEXT NOT NULL, PRIMARY KEY (uid, gid)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS codici (codice TEXT PRIMARY KEY, gid TEXT NOT NULL UNIQUE);
      CREATE TABLE IF NOT EXISTS push (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, creato INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS push_uid ON push (uid);
      CREATE TABLE IF NOT EXISTS coda_push (id INTEGER PRIMARY KEY, destinatari TEXT NOT NULL, contenuto TEXT NOT NULL, urgente INTEGER NOT NULL,
        tentativi INTEGER NOT NULL DEFAULT 0, dopo INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS eventi (id INTEGER PRIMARY KEY AUTOINCREMENT, eid TEXT UNIQUE, created_at INTEGER NOT NULL, client_at INTEGER NOT NULL,
        kind TEXT NOT NULL, name TEXT NOT NULL, platform TEXT NOT NULL, app_version TEXT NOT NULL, user_id TEXT, user_label TEXT, device_id TEXT,
        detail TEXT NOT NULL, delivered_at TEXT, resolved_at TEXT);
      CREATE INDEX IF NOT EXISTS eventi_coda ON eventi (id) WHERE delivered_at IS NULL;
    `);
  }

  private uno<T = Riga>(q: string, ...v: SqlStorageValue[]): T | undefined { return this.sql.exec(q, ...v).toArray()[0] as T | undefined; }

  /** Conta i tentativi in una finestra fissa e si ferma oltre il massimo. */
  private limite(chiave: string, max: number, finestra: number, peso = 1): void {
    const ora = Date.now();
    const r = this.uno<{ n: number; fino: number }>("SELECT n, fino FROM limiti WHERE chiave = ?", chiave);
    const vivo = r && r.fino > ora;
    if (vivo && r.n + peso > max) throw new ErroreApi(429, "troppi_tentativi", `Troppi tentativi. Riprova tra ${Math.ceil((r.fino - ora) / MIN)} minuti.`);
    this.sql.exec("INSERT OR REPLACE INTO limiti VALUES (?, ?, ?)", chiave, (vivo ? r.n : 0) + peso, vivo ? r.fino : ora + finestra);
  }

  /** Come sopra ma in memoria: per le raffiche brevi, senza consumare scritture. */
  private raffica(chiave: string, max: number, finestra: number, peso = 1): boolean {
    const ora = Date.now(), r = this.finestre.get(chiave);
    if (this.finestre.size > 5000) for (const [k, v] of this.finestre) if (v.fino <= ora) this.finestre.delete(k);
    if (!r || r.fino <= ora) { this.finestre.set(chiave, { n: peso, fino: ora + finestra }); return peso <= max; }
    if (r.n + peso > max) return false;
    r.n += peso;
    return true;
  }

  // ── account ──
  private password(p: unknown): string {
    if (typeof p !== "string" || p.length < 8) throw new ErroreApi(400, "password_debole", "La password deve avere almeno 8 caratteri.");
    if (p.length > 200) throw new ErroreApi(400, "password_lunga", "La password e' troppo lunga.");
    return p;
  }
  private async apriSessione(uid: string): Promise<string> {
    const token = casuale(32);
    const ora = Date.now();
    this.sql.exec("INSERT INTO sessioni VALUES (?, ?, ?)", await impronta(token), uid, ora);
    this.sql.exec("UPDATE utenti SET accesso = ? WHERE uid = ?", ora, uid);
    // al massimo 10 dispositivi collegati: si chiude il meno usato
    this.sql.exec("DELETE FROM sessioni WHERE uid = ?1 AND impronta NOT IN (SELECT impronta FROM sessioni WHERE uid = ?1 ORDER BY usata DESC LIMIT 10)", uid);
    return token;
  }
  /** Leggibile e senza caratteri ambigui: va copiato su carta. */
  private codiceRecupero(): string {
    const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let s = "";
    while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && s.length < 16) s += a[b % 31];
    return s.match(/.{4}/g)!.join("-");
  }
  private readonly improntaRecupero = (c: unknown) => impronta(String(c ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""));

  registra(d: { email?: unknown; nome?: unknown; password?: unknown; consenso?: unknown }, o: Origine) {
    return esito(async () => {
      const email = normalizzaEmail(d.email);
      const nome = typeof d.nome === "string" ? d.nome.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40) : "";
      if (!EMAIL.test(email)) throw new ErroreApi(400, "email_non_valida", "Indirizzo email non valido.");
      if (nome.length < 2) throw new ErroreApi(400, "nome_mancante", "Scrivi il nome con cui ti vedranno gli altri (almeno 2 lettere).");
      const password = this.password(d.password);
      if (d.consenso !== true) throw new ErroreApi(400, "consenso_mancante", "Serve il consenso all'informativa.");
      this.limite(`registra:${o.ip}`, 40, ORA); // generoso: un reparto intero puo' registrarsi dallo stesso Wi-Fi
      const giaPresente = () => { if (this.uno("SELECT 1 FROM utenti WHERE email = ?", email)) throw new ErroreApi(409, "email_registrata", "Esiste gia' un account con questa email: accedi."); };
      giaPresente();
      const cifrata = await cifraPassword(password);
      const codice = this.codiceRecupero();
      const recupero = await this.improntaRecupero(codice);
      giaPresente(); // durante il calcolo potrebbe essersi registrato qualcun altro
      const u: Utente = { uid: crypto.randomUUID(), email, nome };
      this.sql.exec("INSERT INTO utenti VALUES (?, ?, ?, ?, ?, ?, NULL)", u.uid, email, nome, cifrata, recupero, Date.now());
      this.scrivi(u, o, { tipo: "event", nome: "registrazione" });
      return { token: await this.apriSessione(u.uid), utente: u, codiceRecupero: codice };
    });
  }

  accedi(d: { email?: unknown; password?: unknown }, o: Origine) {
    return esito(async () => {
      const email = normalizzaEmail(d.email);
      const u = this.uno<Utente & { password: string }>("SELECT uid, email, nome, password FROM utenti WHERE email = ?", email);
      // pochi avvisi per indirizzo e al giorno, altrimenti un attacco riempirebbe Telegram e consumerebbe la quota
      const fallito = (codice: string) => this.raffica(`fallito:${o.ip}`, 10, ORA) && this.ammesso("falliti", 300) && this.scrivi(u ?? null, o, { tipo: "event", nome: "login_fallito", dettagli: { codice, ...(u && { etichetta_non_verificata: true }) } });
      try {
        this.limite(`accedi-ip:${o.ip}`, 60, 15 * MIN);
        this.limite(`accedi:${email.slice(0, 120)}:${o.ip}`, 8, 15 * MIN);
        this.limite(`accedi:${email.slice(0, 120)}`, 40, 15 * MIN); // da piu' indirizzi; alto, cosi' chi sbaglia apposta non chiude fuori il proprietario
      } catch (e) {
        if (this.raffica(`avviso:${o.ip}`, 1, 15 * MIN)) fallito("troppi_tentativi");
        throw e;
      }
      if (!(await verificaPassword(String(d.password ?? "").slice(0, 200), u?.password ?? null)) || !u) {
        fallito(u ? "password_errata" : "account_inesistente");
        throw new ErroreApi(401, "credenziali_errate", "Email o password non corrette.");
      }
      this.sql.exec("DELETE FROM limiti WHERE chiave IN (?, ?)", `accedi:${email}`, `accedi:${email}:${o.ip}`);
      this.scrivi(u, o, { tipo: "event", nome: "login" });
      return { token: await this.apriSessione(u.uid), utente: { uid: u.uid, email: u.email, nome: u.nome } };
    });
  }

  recupera(d: { email?: unknown; codice?: unknown; password?: unknown }, o: Origine) {
    return esito(async () => {
      const email = normalizzaEmail(d.email);
      const password = this.password(d.password);
      this.limite(`recupero-ip:${o.ip}`, 20, ORA);
      this.limite(`recupero:${email.slice(0, 120)}`, 6, ORA);
      const u = this.uno<Utente & { recupero: string }>("SELECT uid, email, nome, recupero FROM utenti WHERE email = ?", email);
      if (!u || u.recupero !== (await this.improntaRecupero(d.codice))) {
        if (this.raffica(`fallito:${o.ip}`, 10, ORA) && this.ammesso("falliti", 300)) this.scrivi(u ?? null, o, { tipo: "event", nome: "recupero_password_fallito", dettagli: { codice: "codice_errato", ...(u && { etichetta_non_verificata: true }) } });
        throw new ErroreApi(401, "codice_errato", "Email o codice di recupero non corretti.");
      }
      const codice = await this.nuovaPassword(u.uid, password, true);
      this.sql.exec("DELETE FROM limiti WHERE chiave IN (?, ?)", `accedi:${email}`, `recupero:${email}`);
      this.scrivi(u, o, { tipo: "event", nome: "password_recuperata_con_codice" });
      return { token: await this.apriSessione(u.uid), utente: { uid: u.uid, email: u.email, nome: u.nome }, codiceRecupero: codice! };
    });
  }

  /** Cambiando password si chiudono tutte le sessioni aperte e le notifiche. */
  private async nuovaPassword(uid: string, password: string, conCodice: boolean): Promise<string | null> {
    const cifrata = await cifraPassword(password);
    const codice = conCodice ? this.codiceRecupero() : null;
    this.sql.exec("UPDATE utenti SET password = ? WHERE uid = ?", cifrata, uid);
    if (codice) this.sql.exec("UPDATE utenti SET recupero = ? WHERE uid = ?", await this.improntaRecupero(codice), uid);
    this.sql.exec("DELETE FROM sessioni WHERE uid = ?", uid);
    this.sql.exec("DELETE FROM push WHERE uid = ?", uid); // un telefono rubato non deve continuare a ricevere: gli altri si riattivano al nuovo accesso
    return codice;
  }
  private async conferma(uid: string, password: unknown): Promise<void> {
    this.limite(`conferma:${uid}`, 8, 15 * MIN);
    const r = this.uno<{ password: string }>("SELECT password FROM utenti WHERE uid = ?", uid);
    if (!(await verificaPassword(String(password ?? "").slice(0, 200), r?.password ?? null))) throw new ErroreApi(403, "password_errata", "La password attuale non e' corretta.");
  }
  cambiaPassword(u: Utente, d: { attuale?: unknown; nuova?: unknown }, o: Origine) {
    return esito(async () => {
      const nuova = this.password(d.nuova);
      await this.conferma(u.uid, d.attuale);
      await this.nuovaPassword(u.uid, nuova, false);
      this.scrivi(u, o, { tipo: "event", nome: "password_cambiata" });
      return { token: await this.apriSessione(u.uid) };
    });
  }
  rigeneraCodice(u: Utente, d: { password?: unknown }, o: Origine) {
    return esito(async () => {
      await this.conferma(u.uid, d.password);
      const codiceRecupero = this.codiceRecupero();
      this.sql.exec("UPDATE utenti SET recupero = ? WHERE uid = ?", await this.improntaRecupero(codiceRecupero), u.uid);
      this.scrivi(u, o, { tipo: "event", nome: "codice_recupero_creato" });
      return { codiceRecupero };
    });
  }
  confermaPassword(u: Utente, password: unknown) { return esito(() => this.conferma(u.uid, password)); }

  /** Le uscite vanno lasciate prima (lo fa index.ts). */
  elimina(u: Utente, o: Origine): void {
    for (const t of ["sessioni", "appartenenze", "push", "utenti"]) this.sql.exec(`DELETE FROM ${t} WHERE uid = ?`, u.uid);
    this.scrivi(u, o, { tipo: "event", nome: "account_eliminato", dettagli: { etichetta_non_verificata: true } });
    this.sql.exec("UPDATE eventi SET user_label = NULL WHERE user_id = ? AND delivered_at IS NOT NULL", u.uid);
  }

  async utente(token: string): Promise<Utente | null> {
    if (!/^[\w-]{43}$/.test(token)) return null;
    const h = await impronta(token);
    const r = this.uno<Utente & { usata: number }>("SELECT u.uid, u.email, u.nome, s.usata FROM sessioni s JOIN utenti u ON u.uid = s.uid WHERE s.impronta = ?", h);
    const ora = Date.now();
    if (!r || r.usata < ora - SESSIONE) return null;
    if (r.usata < ora - GIORNO) this.sql.exec("UPDATE sessioni SET usata = ? WHERE impronta = ?", ora, h);
    return { uid: r.uid, email: r.email, nome: r.nome };
  }
  async esci(token: string, u: Utente, o: Origine, endpoint: unknown): Promise<void> {
    this.sql.exec("DELETE FROM sessioni WHERE impronta = ?", await impronta(token));
    if (typeof endpoint === "string") this.sql.exec("DELETE FROM push WHERE endpoint = ? AND uid = ?", endpoint, u.uid);
    this.scrivi(u, o, { tipo: "event", nome: "logout" });
  }

  // ── indice delle uscite ──
  usciteDi(uid: string): string[] { return this.sql.exec("SELECT gid FROM appartenenze WHERE uid = ?", uid).toArray().map((r) => String(r.gid)); }
  prenota(uid: string, gid: string, codice: string) {
    return esito(() => {
      if (!codiceValido(codice)) throw new ErroreApi(400, "codice_non_valido", "Codice invito non valido.");
      const e = this.uno<{ gid: string }>("SELECT gid FROM codici WHERE codice = ?", codice);
      if (e && e.gid !== gid) throw new ErroreApi(409, "codice_occupato", "Codice gia' in uso: crea di nuovo l'uscita.");
      if (!e && this.usciteDi(uid).length >= 30) throw new ErroreApi(400, "troppe_uscite", "Hai gia' 30 uscite: lasciane qualcuna.");
      if (!e) this.limite(`crea:${uid}`, 20, ORA);
      this.sql.exec("INSERT OR IGNORE INTO codici VALUES (?, ?)", codice, gid);
    });
  }
  cercaCodice(uid: string, codice: string) {
    return esito(() => {
      this.limite(`codice:${uid}`, 20, 10 * MIN); // 31^8 combinazioni: impossibile indovinarne uno
      const r = codiceValido(codice) ? this.uno<{ gid: string }>("SELECT gid FROM codici WHERE codice = ?", codice) : undefined;
      if (!r) throw new ErroreApi(404, "codice_inesistente", "Nessuna uscita con questo codice. Controllalo con chi l'ha creata.");
      return r.gid;
    });
  }
  cambiaCodice(gid: string, codice: string): void {
    this.sql.exec("DELETE FROM codici WHERE gid = ?", gid);
    this.sql.exec("INSERT OR REPLACE INTO codici VALUES (?, ?)", codice, gid);
  }
  aggiungi(uid: string, gid: string): void { this.sql.exec("INSERT OR IGNORE INTO appartenenze VALUES (?, ?)", uid, gid); }
  togli(uid: string, gid: string): void { this.sql.exec("DELETE FROM appartenenze WHERE uid = ? AND gid = ?", uid, gid); }
  chiudi(gid: string): void {
    this.sql.exec("DELETE FROM codici WHERE gid = ?", gid);
    this.sql.exec("DELETE FROM appartenenze WHERE gid = ?", gid);
  }

  // ── notifiche push ──
  registraPush(u: Utente, s: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }, o: Origine) {
    return esito(() => {
      const { p256dh, auth } = s?.keys ?? {};
      if (!endpointValido(s?.endpoint) || typeof p256dh !== "string" || !/^[\w-]{87}=?$/.test(p256dh) || typeof auth !== "string" || !/^[\w-]{22}(==)?$/.test(auth)) {
        throw new ErroreApi(400, "push_non_valida", "Questo browser non fornisce un indirizzo di notifica valido.");
      }
      const prima = this.uno<{ uid: string; p256dh: string; auth: string }>("SELECT uid, p256dh, auth FROM push WHERE endpoint = ?", s.endpoint);
      if (prima?.uid === u.uid && prima.p256dh === p256dh && prima.auth === auth) return; // l'app la rimanda a ogni avvio: niente da riscrivere
      this.sql.exec("INSERT OR REPLACE INTO push VALUES (?, ?, ?, ?, ?)", s.endpoint, u.uid, p256dh, auth, Date.now());
      this.sql.exec("DELETE FROM push WHERE uid = ?1 AND endpoint NOT IN (SELECT endpoint FROM push WHERE uid = ?1 ORDER BY creato DESC LIMIT 6)", u.uid);
      if (prima?.uid !== u.uid) this.scrivi(u, o, { tipo: "event", nome: "push_attivate" });
    });
  }
  togliPush(u: Utente, endpoint: unknown, o: Origine): void {
    const n = this.sql.exec("DELETE FROM push WHERE endpoint = ? AND uid = ?", String(endpoint), u.uid).rowsWritten;
    if (n) this.scrivi(u, o, { tipo: "event", nome: "push_disattivate" });
  }
  provaPush(u: Utente, o: Origine) {
    return esito(async () => {
      this.limite(`prova:${u.uid}`, 10, 10 * MIN);
      const inviate = await this.notifica([u.uid], { titolo: "ScoutSafe ⛺", testo: "Le notifiche funzionano. Buona strada!", tag: "prova", url: "/app/" });
      if (!inviate) throw new ErroreApi(409, "push_assente", "Su questo account non ci sono dispositivi con le notifiche attive.");
      this.scrivi(u, o, { tipo: "event", nome: "notifica_prova" });
      return { dispositivi: inviate };
    });
  }
  /** Mette in coda: la spedizione la fa l'alarm, che riprova da solo se un servizio push non risponde. */
  async notifica(uids: string[], a: Avviso): Promise<number> {
    const contenuto = JSON.stringify({
      notification: {
        title: a.titolo.slice(0, 100), body: a.testo.slice(0, 240), tag: a.tag, renotify: true, icon: "/app/icons/icon-192x192.png", badge: "/app/icons/badge.png",
        vibrate: a.urgente ? [300, 100, 300, 100, 600] : [150], requireInteraction: !!a.urgente,
        data: { onActionClick: { default: { operation: "navigateLastFocusedOrOpen", url: a.url } } },
      },
    });
    const destinatari = [...new Set(uids)].flatMap((uid) => this.sql.exec<{ endpoint: string }>("SELECT endpoint FROM push WHERE uid = ?", uid).toArray().map((r) => r.endpoint));
    if (destinatari.length) {
      this.sql.exec("INSERT INTO coda_push (destinatari, contenuto, urgente, dopo) VALUES (?, ?, ?, ?)", JSON.stringify(destinatari), contenuto, a.urgente ? 1 : 0, Date.now());
      await this.ctx.storage.setAlarm(Date.now());
    }
    return destinatari.length;
  }
  override async alarm(): Promise<void> {
    const righe = this.sql.exec<{ id: number; destinatari: string; contenuto: string; urgente: number; tentativi: number }>(
      "SELECT * FROM coda_push WHERE dopo <= ? ORDER BY urgente DESC, id LIMIT ?", Date.now(), PER_GIRO).toArray();
    const chiavi = { pubblica: this.env.VAPID_PUBBLICA, privata: this.env.VAPID_PRIVATA };
    let posti = PER_GIRO;
    const lavori = [];
    for (const m of righe) {
      if (!posti) break;
      const resto = JSON.parse(m.destinatari) as string[], ora = resto.splice(0, posti);
      posti -= ora.length;
      lavori.push({ m, ora, resto, rifare: [] as string[] });
    }
    await Promise.all(lavori.flatMap(({ m, ora, rifare }) => ora.map(async (endpoint) => {
      const s = this.uno<{ endpoint: string; p256dh: string; auth: string }>("SELECT endpoint, p256dh, auth FROM push WHERE endpoint = ?", endpoint);
      if (!s) return;
      const r = await invia(s, m.contenuto, m.urgente === 1, chiavi);
      if (r === "scaduta") this.sql.exec("DELETE FROM push WHERE endpoint = ?", endpoint);
      if (r === "riprova") rifare.push(endpoint);
    })));
    for (const { m, resto, rifare } of lavori) {
      if (resto.length) this.sql.exec("UPDATE coda_push SET destinatari = ? WHERE id = ?", JSON.stringify(resto), m.id);
      else this.sql.exec("DELETE FROM coda_push WHERE id = ?", m.id);
      if (rifare.length && m.tentativi < 6) {
        this.sql.exec("INSERT INTO coda_push (destinatari, contenuto, urgente, tentativi, dopo) VALUES (?, ?, ?, ?, ?)", JSON.stringify(rifare), m.contenuto, m.urgente, m.tentativi + 1, Date.now() + 15_000 * 2 ** m.tentativi);
      }
    }
    const prossima = this.uno<{ t: number | null }>("SELECT min(dopo) AS t FROM coda_push")?.t;
    if (prossima != null) await this.ctx.storage.setAlarm(Math.max(prossima, Date.now()));
  }

  // ── tracciamento (coda per il bot Telegram) ──
  /** Nome utente, ora di arrivo e stato di consegna li decide sempre il server. Un evento gia' ricevuto (stesso id) non si ripete. */
  private scrivi(u: Utente | null, o: Origine, e: EventoApp): boolean {
    if (!/^[a-z0-9_]{1,60}$/.test(e.nome) || !["event", "error"].includes(e.tipo)) return false;
    const ora = Date.now();
    const alle = typeof e.alle === "number" && e.alle < ora + 5 * MIN && e.alle > ora - 30 * GIORNO ? Math.round(e.alle) : ora;
    let dettagli = JSON.stringify(e.dettagli && typeof e.dettagli === "object" && !Array.isArray(e.dettagli) ? e.dettagli : {});
    if (dettagli.length > 3500) dettagli = JSON.stringify({ msg: String(e.dettagli?.msg ?? "dettagli troppo lunghi").slice(0, 1000) });
    const n = this.sql.exec(
      "INSERT OR IGNORE INTO eventi (eid, created_at, client_at, kind, name, platform, app_version, user_id, user_label, device_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
      e.id && /^[\w-]{8,60}$/.test(e.id) ? e.id : null, ora, alle, e.tipo, e.nome, o.piattaforma, o.versione, u?.uid ?? null, u?.email ?? null, o.dispositivo, dettagli).toArray().length;
    return n > 0; // rowsWritten conterebbe anche le scritture interne di un doppione ignorato
  }
  evento(u: Utente | null, o: Origine, e: EventoApp): void { if (e.tipo === "event" || this.raffica("errori-server", 20, MIN)) this.scrivi(u, o, e); }
  /** Tetto al giorno, contato su disco: protegge la quota gratuita, condivisa con gli altri bot. */
  private ammesso(chiave: string, max: number, peso = 1): boolean {
    try { this.limite(`giorno:${chiave}`, max, GIORNO, peso); return true; } catch { return false; }
  }
  /** Dall'app. Oltre i limiti si scarta in silenzio: il tracciamento non deve mai disturbare chi usa l'app. */
  eventi(u: Utente | null, o: Origine, lista: unknown): number {
    if (!Array.isArray(lista)) return 0;
    const validi = lista.slice(0, 50).filter((e): e is EventoApp => !!e && typeof e === "object" && !String(e.id ?? "").startsWith("az-") && // "az-" lo usa il server
      (e.tipo === "error" ? e.nome === "errore_js" : e.tipo === "event" && (u ? DAL_TELEFONO.has(e.nome) : SENZA_ACCOUNT.includes(e.nome))));
    const n = validi.length;
    if (!n || !this.raffica(`eventi:${u?.uid ?? o.ip}`, 120, MIN, n)) return 0;
    if (u ? !this.ammesso(`eventi:${u.uid}`, 500, n) : !this.raffica(`eventi-giorno:${o.ip}`, 200, GIORNO, n)) return 0;
    if (!this.ammesso(u ? "eventi" : "eventi-anonimi", u ? 5000 : 800, n)) return 0;
    return validi.filter((e) => this.scrivi(u, o, { ...e, dettagli: ripulisci(e) })).length;
  }

  // Usate solo dall'ingresso interno Telemetria.
  leggi(consegnati: boolean, dopo: number, max: number): Record<string, unknown>[] {
    return this.sql.exec(`SELECT * FROM eventi WHERE delivered_at IS ${consegnati ? "NOT NULL" : "NULL"} AND id > ? ORDER BY id LIMIT ?`, dopo, max).toArray()
      .map(({ eid: _, ...r }) => ({ ...r, created_at: iso(Number(r.created_at)), client_at: iso(Number(r.client_at)), detail: JSON.parse(String(r.detail)) }));
  }
  conta(): number { return Number(this.uno("SELECT count(*) AS n FROM eventi WHERE delivered_at IS NULL")!.n); }
  segna(ids: number[], colonna: "delivered_at" | "resolved_at", quando: string): void {
    for (const id of ids) this.sql.exec(`UPDATE eventi SET ${colonna} = ? WHERE id = ?`, quando, id);
  }
  utenti(): Record<string, unknown>[] {
    return this.sql.exec("SELECT uid, email, creato, accesso FROM utenti ORDER BY accesso DESC NULLS LAST").toArray()
      .map((r) => ({ user_id: r.uid, email: r.email, created_at: iso(Number(r.creato)), last_sign_in_at: r.accesso ? iso(Number(r.accesso)) : null }));
  }
  /** Una volta al giorno, su richiesta del bot. Gli errori ancora aperti restano. */
  pulisci(giorni: number): number {
    const ora = Date.now();
    this.sql.exec("DELETE FROM limiti WHERE fino < ?", ora);
    this.sql.exec("DELETE FROM sessioni WHERE usata < ?", ora - SESSIONE);
    return this.sql.exec("DELETE FROM eventi WHERE delivered_at IS NOT NULL AND created_at < ? AND (kind = 'event' OR resolved_at IS NOT NULL)", ora - Math.max(giorni, 7) * GIORNO).rowsWritten;
  }
}
