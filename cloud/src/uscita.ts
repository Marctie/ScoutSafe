import { DurableObject } from "cloudflare:workers";
import { applica, type Azione, AzioneRifiutata, codiceValido, type Effetto, entra, type Gruppo, idValido, nuovoCodice, nuovoGruppo, type Uscita } from "../../src/app/uscite/logica.ts";
import { type Avviso, type Env, ErroreApi, esito, type Utente } from "./tipi.ts";

const MIN = 60_000, ORA = 60 * MIN, GIORNO = 24 * ORA;
const CONSERVA = 60 * GIORNO; // dopo il rientro chat, elenchi e contatti vengono cancellati
const quando = (ms: number) => new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(ms);

export interface EsitoAzione { gruppo: Gruppo | null; effetto: Effetto; chiusa: boolean }

/** Cose da dire al Registro dopo una modifica: avvisi push, persone uscite, codice nuovo. */
type Uscente = { uids: string[]; avviso: Avviso } | { via: string } | { codice: string };

/** Una uscita: partecipanti, programma, chat. Ogni lettura e scrittura controlla qui che chi chiede ne faccia parte. */
export class UscitaDO extends DurableObject<Env> {
  private g: Gruppo | null;
  private uscenti: Uscente[];
  private spedendo: Promise<void> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.g = ctx.storage.kv.get<Gruppo>("gruppo") ?? null;
    this.uscenti = ctx.storage.kv.get<Uscente[]>("uscenti") ?? [];
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  private get registro() { return this.env.REGISTRO.getByName("main"); }
  private salva(g: Gruppo): void { g.rev = (this.g?.rev ?? 0) + 1; this.ctx.storage.kv.put("gruppo", g); this.g = g; }
  private mia(uid: string): Gruppo {
    // stessa risposta se non esiste o se non ne fai parte: da fuori non si distingue
    if (!this.g?.membri.some((m) => m.uid === uid)) throw new ErroreApi(404, "uscita_inesistente", "Non fai parte di questa uscita, o e' stata chiusa.");
    return this.g;
  }
  private ora(at: unknown): number {
    const adesso = Date.now();
    return typeof at === "number" && at <= adesso + 5 * MIN && at > adesso - 30 * GIORNO ? Math.round(at) : adesso;
  }

  crea(id: string, d: { codice: string; uscita: Uscita; at?: number }, u: Utente) {
    return esito(async () => {
      if (this.g) {
        // stesso creatore che riprova dopo una risposta persa
        if (this.g.membri.some((m) => m.uid === u.uid)) return { gruppo: this.g, nuova: false };
        throw new ErroreApi(409, "uscita_esistente", "Uscita gia' esistente.");
      }
      const g = this.regole(() => nuovoGruppo(id, d.codice, d.uscita, u, this.ora(d.at)));
      this.salva(g);
      await this.sveglia(true);
      return { gruppo: g, nuova: true };
    });
  }

  entra(u: Utente, codice: string) {
    return esito(async () => {
      // il codice cambia quando si toglie qualcuno: quello vecchio non deve piu' aprire la porta
      if (!this.g || (this.g.codice !== codice && !this.g.membri.some((m) => m.uid === u.uid))) throw new ErroreApi(404, "codice_inesistente", "Questa uscita e' stata chiusa.");
      const g = structuredClone(this.g);
      const nuovo = this.regole(() => entra(g, u, Date.now()));
      if (nuovo) {
        this.salva(g);
        this.trasmetti(g);
        this.avvisa(g.membri.filter((m) => m.ruolo === "capo" && m.uid !== u.uid).map((m) => m.uid), { titolo: g.uscita.nome, testo: `${u.nome} si è unito all'uscita`, tag: "membri" });
        await this.spedisci();
      }
      return { gruppo: g, nuovo };
    });
  }

  stato(uid: string) { return esito(() => this.mia(uid)); }

  azione(uid: string, a: Azione) {
    return esito(async (): Promise<EsitoAzione> => {
      const prima = this.mia(uid);
      if (!a || !idValido(a.id)) throw new ErroreApi(400, "azione_non_valida", "Azione non valida.");
      const at = this.ora(a.at);
      const g = structuredClone(prima); // se una regola rifiuta l'azione lo stato vero non e' stato toccato
      const effetto = this.regole(() => applica(g, { ...a, at } as Azione, uid));
      if (!effetto) return { gruppo: g, effetto: null, chiusa: false };
      if (!g.membri.length) {
        await this.chiudi();
        return { gruppo: null, effetto, chiusa: true };
      }
      if (effetto.tipo === "rimuovi") this.uscenti.push({ codice: (g.codice = nuovoCodice()) });
      this.salva(g);
      const fuori = prima.membri.filter((m) => !g.membri.some((x) => x.uid === m.uid));
      for (const m of fuori) {
        this.uscenti.push({ via: m.uid });
        for (const ws of this.ctx.getWebSockets(m.uid)) ws.close(4403, "fuori");
      }
      this.trasmetti(g, effetto);
      this.annuncia(prima, g, effetto, a, at, uid);
      // salvati insieme alla modifica: se qualcosa si interrompe adesso, un SOS non resta senza notifica
      if (fuori.length || this.uscenti.some((x) => "avviso" in x && x.avviso.urgente)) this.conserva();
      if (effetto.tipo === "modifica" || effetto.tipo === "rientrati") await this.sveglia(true);
      await this.spedisci();
      return { gruppo: effetto.tipo === "esci" ? null : g, effetto, chiusa: false };
    });
  }

  private regole<T>(f: () => T): T {
    try {
      return f();
    } catch (e) {
      if (e instanceof AzioneRifiutata) throw new ErroreApi(422, "non_permesso", e.message);
      throw e;
    }
  }

  scollega(uid: string): void { for (const ws of this.ctx.getWebSockets(uid)) ws.close(4401, "accedi"); }

  // ── tempo reale ──
  override async fetch(r: Request): Promise<Response> {
    const uid = r.headers.get("x-uid") ?? "";
    if (!this.g?.membri.some((m) => m.uid === uid)) return new Response(null, { status: 404 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server, [uid]);
    server.send(JSON.stringify({ gruppo: this.g }));
    return new Response(null, { status: 101, webSocket: client, headers: { "sec-websocket-protocol": "scoutsafe" } });
  }
  override webSocketMessage(): void { /* dal telefono arrivano solo ping, gia' gestiti: le azioni passano dalle richieste normali */ }
  override webSocketClose(ws: WebSocket, codice: number): void { try { ws.close(codice === 1005 || codice === 1006 ? 1000 : codice); } catch { /* gia' chiusa */ } }

  private trasmetti(g: Gruppo, e?: Effetto): void {
    const { messaggi: _, ...senza } = g;
    const testo = JSON.stringify({ stato: senza, messaggio: e?.messaggio });
    for (const ws of this.ctx.getWebSockets()) try { ws.send(testo); } catch { /* si ricollega da solo */ }
  }
  /** Ha la chat aperta davanti proprio adesso (ha risposto al ping da poco)? */
  private presente(uid: string): boolean {
    return this.ctx.getWebSockets(uid).some((ws) => Date.now() - (this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0) < 45_000);
  }

  // ── notifiche ──
  private avvisa(uids: string[], a: Omit<Avviso, "url">): void {
    if (uids.length && this.g) this.uscenti.push({ uids, avviso: { ...a, tag: `${a.tag}-${this.g.id}`, url: `/app/#/tabs/uscite/${this.g.id}` } });
  }
  private conserva(): void {
    if (this.uscenti.length) this.ctx.storage.kv.put("uscenti", this.uscenti);
    else this.ctx.storage.kv.delete("uscenti");
  }
  /** Se il Registro non risponde la modifica resta valida e ci riprova l'alarm: chi ha agito non deve rifare nulla. */
  private spedisci(): Promise<void> {
    return (this.spedendo ??= (async () => {
      const salvati = this.ctx.storage.kv.get("uscenti") !== undefined;
      try {
        for (let x = this.uscenti[0]; x; x = this.uscenti[0]) {
          if ("avviso" in x) await this.registro.notifica(x.uids, x.avviso);
          else if ("via" in x) await this.registro.togli(x.via, this.g?.id ?? "");
          else await this.registro.cambiaCodice(this.g?.id ?? "", x.codice);
          this.uscenti.shift();
        }
        if (salvati) this.conserva();
      } catch (e) {
        console.error("Avvisi rimandati:", e);
        this.conserva();
        await this.ctx.storage.setAlarm(Date.now() + 10_000);
      }
    })().finally(() => { this.spedendo = null; }));
  }
  private annuncia(prima: Gruppo, g: Gruppo, e: NonNullable<Effetto>, a: Azione, at: number, uid: string): void {
    const nome = prima.membri.find((m) => m.uid === uid)!.nome;
    const altri = g.membri.map((m) => m.uid).filter((x) => x !== uid);
    const titolo = g.uscita.nome;
    switch (e.tipo) {
      case "messaggio":
        return this.avvisa(altri.filter((x) => !this.presente(x)), { titolo, testo: `${nome}: ${e.messaggio!.testo}`, tag: "chat" });
      case "sos":
        return this.avvisa(altri, { titolo: `🆘 SOS di ${nome}`, testo: `${titolo}${e.sos!.testo ? ` · ${e.sos!.testo}` : ""} · ${e.sos!.lat == null ? "Posizione non disponibile" : "Tocca per vedere dov'è"}`, tag: `sos-${e.sos!.id}`, urgente: true });
      case "sos_chiuso": {
        const s = prima.sos.find((x) => x.id === (a as { sos: string }).sos)!;
        return this.avvisa(altri, { titolo, testo: `✅ SOS di ${prima.membri.find((m) => m.uid === s.uid)?.nome ?? "un partecipante"} chiuso da ${nome}`, tag: `sos-${s.id}` });
      }
      case "appello": // se e' partito senza rete e arriva ore dopo non ha piu' senso disturbare
        return Date.now() - at < 2 * ORA ? this.avvisa(altri, { titolo: `📣 Appello · ${titolo}`, testo: `${nome} sta facendo l'appello: tocca e conferma che ci sei`, tag: "appello", urgente: true }) : undefined;
      case "modifica": {
        const x = prima.uscita, y = g.uscita;
        const cambiato = x.ritrovo !== y.ritrovo || x.rientro !== y.rientro || x.luogoRitrovo !== y.luogoRitrovo || x.destinazione.nome !== y.destinazione.nome;
        return cambiato ? this.avvisa(altri, { titolo, testo: `Programma cambiato. Ritrovo: ${quando(y.ritrovo)}${y.luogoRitrovo ? `, ${y.luogoRitrovo}` : ""}`, tag: "programma" }) : undefined;
      }
      case "rientrati":
        return this.avvisa(altri, { titolo, testo: "✅ Rientrati tutti. Buona strada!", tag: "programma" });
      case "rimuovi":
        return this.avvisa([(a as { uid: string }).uid], { titolo, testo: "Non fai più parte di questa uscita", tag: "membri" });
    }
  }

  // ── promemoria: un alarm solo, sul prossimo che scade ──
  /** Se l'uscita era gia' vecchia quando e' stata scritta, i 60 giorni partono da allora. */
  private cancella(g: Gruppo): number {
    const t = Math.max(g.uscita.rientro, g.rientrati ?? 0) + CONSERVA, scritta = this.ctx.storage.kv.get<number>("scritta") ?? 0;
    return t > scritta ? t : scritta + CONSERVA;
  }
  private scadenze(g: Gruppo): [string, number][] {
    const { ritrovo, rientro } = g.uscita;
    return [
      ...(g.rientrati ? [] : [["domani", ritrovo - GIORNO], ["tra_poco", ritrovo - ORA], ["rientro", rientro + ORA]] as [string, number][]),
      ["cancella", this.cancella(g)],
    ];
  }
  private async sveglia(ricomincia: boolean): Promise<void> {
    if (!this.g) return;
    if (ricomincia) { this.ctx.storage.kv.put("fatti", Date.now()); this.ctx.storage.kv.put("scritta", Date.now()); }
    const da = this.ctx.storage.kv.get<number>("fatti") ?? 0;
    const prossima = this.scadenze(this.g).map(([, t]) => t).filter((t) => t > da).sort((a, b) => a - b)[0];
    if (prossima) await this.ctx.storage.setAlarm(this.uscenti.length ? Math.min(prossima, Date.now() + 10_000) : prossima);
  }
  override async alarm(): Promise<void> {
    const g = this.g;
    if (!g) return;
    const ora = Date.now(), da = this.ctx.storage.kv.get<number>("fatti") ?? 0;
    const scadute = this.scadenze(g).filter(([, t]) => t > da && t <= ora);
    const tutti = g.membri.map((m) => m.uid), titolo = g.uscita.nome;
    const dove = g.uscita.luogoRitrovo ? `, ${g.uscita.luogoRitrovo}` : "";
    for (const [cosa] of scadute) {
      if (cosa === "cancella") return this.chiudi();
      if (cosa === "domani") this.avvisa(tutti, { titolo, testo: `Si parte domani! Ritrovo: ${quando(g.uscita.ritrovo)}${dove}`, tag: "programma" });
      if (cosa === "tra_poco") this.avvisa(tutti, { titolo, testo: `Ritrovo tra un'ora: ${quando(g.uscita.ritrovo)}${dove}`, tag: "programma" });
      if (cosa === "rientro") this.avvisa(tutti, { titolo: `⏰ ${titolo}`, testo: "Il rientro era previsto un'ora fa. Siete tornati tutti? Un capo lo confermi nell'app.", tag: "programma", urgente: true });
    }
    if (scadute.length) { this.ctx.storage.kv.put("fatti", ora); this.conserva(); } // insieme: un promemoria non si perde e non si ripete
    await this.sveglia(false);
    await this.spedisci();
  }
  private async chiudi(): Promise<void> {
    const id = this.g?.id;
    for (const ws of this.ctx.getWebSockets()) ws.close(4403, "chiusa");
    this.g = null;
    this.uscenti = [];
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    if (id) await this.registro.chiudi(id);
  }
}
