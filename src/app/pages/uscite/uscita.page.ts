import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ActionSheetController, IonContent, IonicModule, ModalController } from '@ionic/angular';
import { BarraStatoComponent } from '../../condivisi/barra-stato.component';
import { LettoreQrComponent } from '../../condivisi/lettore-qr.component';
import { MappaComponent, Segno } from '../../condivisi/mappa.component';
import { MostraQrComponent } from '../../condivisi/mostra-qr.component';
import { UiService } from '../../condivisi/ui.service';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { GeolocationService, GeoPosition } from '../../services/geolocation.service';
import { leggi, scrivi } from '../../services/memoria';
import { QrService } from '../../services/qr.service';
import { TracciamentoService } from '../../services/tracciamento.service';
import { UsciteService } from '../../services/uscite.service';
import { distanza, Membro, Messaggio, punto, rotta, Sos, TIPI, Voce } from '../../uscite/logica';
import { riceviMessaggi } from './passaparola';

type Parte = 'programma' | 'chat' | 'persone' | 'materiale';

@Component({
  selector: 'app-uscita',
  standalone: true,
  imports: [IonicModule, FormsModule, RouterLink, DatePipe, BarraStatoComponent, MappaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './uscita.page.html',
})
export class UscitaPage {
  private uscite = inject(UsciteService);
  private auth = inject(AuthService);
  readonly api = inject(ApiService);
  private readonly chiaveSegue = `scoutsafe_segue_${this.api.uid}`;
  private geo = inject(GeolocationService);
  private ui = inject(UiService);
  private router = inject(Router);
  private modale = inject(ModalController);
  private fogli = inject(ActionSheetController);
  private qr = inject(QrService);
  private tracciamento = inject(TracciamentoService);
  private contenuto = viewChild(IonContent);
  readonly gid = inject(ActivatedRoute).snapshot.paramMap.get('id')!;
  readonly tipi = TIPI;

  readonly u = computed(() => this.uscite.vista(this.gid));
  readonly io = computed(() => this.auth.utente()?.uid ?? '');
  readonly capo = computed(() => this.u()?.membri.find(m => m.uid === this.io())?.ruolo === 'capo');
  readonly parte = signal<Parte>('programma');
  readonly mia = signal<GeoPosition | null>(null);
  readonly visibile = signal(false);
  /** Aggiorna la posizione ogni 5 minuti finche' l'app resta aperta. */
  readonly segue = signal(leggi<string[]>(this.chiaveSegue, []).includes(this.gid));
  private giro?: ReturnType<typeof setInterval>;
  testo = '';
  voce = '';

  readonly sosAperti = computed(() => this.u()?.sos.filter(s => !s.chiuso) ?? []);
  readonly chiamaAppello = computed(() => { const a = this.u()?.appello; return !!a && !a.presenti[this.io()] && Date.now() - a.alle < 12 * 3_600_000; });
  readonly mancano = computed(() => { const u = this.u(), a = u?.appello; return a ? u!.membri.filter(m => !a.presenti[m.uid]) : []; });
  readonly segni = computed<Segno[]>(() => {
    const u = this.u();
    if (!u) return [];
    const d = u.uscita.destinazione;
    return [
      ...(d.lat != null ? [{ lat: d.lat, lng: d.lng!, testo: d.nome }] : []),
      ...Object.entries(u.posizioni).map(([uid, p]) => ({ lat: p.lat, lng: p.lng, testo: this.nome(uid), colore: uid === this.io() ? '#1f5fa8' : '#bc6c25', lettera: this.nome(uid).slice(0, 2) })),
      ...this.sosAperti().filter(s => s.lat != null).map(s => ({ lat: s.lat!, lng: s.lng!, testo: `SOS ${this.nome(s.uid)}`, colore: '#c5283d', lettera: '🆘' })),
    ];
  });
  readonly strada = computed(() => { const d = this.u()?.uscita.destinazione, m = this.mia(); return d?.lat != null && m ? this.verso(m, { lat: d.lat, lng: d.lng! }) : ''; });
  readonly giorni = computed(() => {
    const out: { giorno: number; messaggi: Messaggio[] }[] = [];
    for (const m of this.u()?.messaggi ?? []) {
      const g = new Date(m.alle).setHours(0, 0, 0, 0);
      if (out[out.length - 1]?.giorno !== g) out.push({ giorno: g, messaggi: [] });
      out[out.length - 1].messaggi.push(m);
    }
    return out;
  });

  constructor() {
    // con la chat davanti i messaggi sono letti, e si resta in fondo
    effect(() => {
      const n = this.u()?.messaggi.length;
      if (this.parte() !== 'chat' || !this.visibile() || n === undefined) return;
      setTimeout(() => { this.uscite.segnaLetti(this.gid); void this.contenuto()?.scrollToBottom(150); }, 60);
    });
  }
  ionViewWillEnter(): void {
    this.visibile.set(true);
    this.uscite.segui(this.gid);
    void this.uscite.sincronizza();
    if (this.segue()) this.avviaGiro();
  }
  ionViewWillLeave(): void { this.visibile.set(false); this.uscite.segui(null); clearInterval(this.giro); }

  nome(uid: string): string { return uid === this.io() ? 'Tu' : (this.u()?.membri.find(m => m.uid === uid)?.nome ?? 'Ex partecipante'); }
  cambia(p: unknown): void { this.parte.set(p as Parte); }
  verso(a: { lat: number; lng: number }, b: { lat: number; lng: number }): string { const r = rotta(a, b); return r.metri < 30 ? 'sei arrivato' : `${distanza(r.metri)} verso ${punto(r.gradi)}`; }
  dove(uid: string): string { const p = this.u()?.posizioni[uid], m = this.mia(); return p && m && uid !== this.io() ? this.verso(m, p) : ''; }
  daQuanto(ms: number): string { const m = Math.round((Date.now() - ms) / 60_000); return m < 1 ? 'adesso' : m < 60 ? `${m} min fa` : m < 1440 ? `${Math.round(m / 60)} h fa` : `${Math.round(m / 1440)} g fa`; }

  private fai(...a: Parameters<UsciteService['fai']> extends [string, infer N] ? [N] : never): boolean {
    try { this.uscite.fai(this.gid, a[0]); return true; } catch (e) { void this.ui.errore(e); return false; }
  }

  // ── chat ──
  invia(): void {
    if (this.testo.trim() && this.fai({ tipo: 'messaggio', testo: this.testo })) this.testo = '';
  }
  async passaparola(): Promise<void> {
    const f = await this.fogli.create({
      header: 'Messaggi senza rete', subHeader: 'I telefoni si passano gli ultimi messaggi inquadrandosi a vicenda.',
      buttons: [{ text: 'Mostra i miei messaggi', icon: 'qr-code-outline', role: 'mostra' }, { text: 'Leggi quelli di un compagno', icon: 'camera-outline', role: 'leggi' }, { text: 'Annulla', role: 'cancel' }],
    });
    await f.present();
    const { role } = await f.onDidDismiss();
    try {
      if (role === 'mostra') {
        const { testo, quanti } = await this.qr.messaggi(this.gid, this.u()!.messaggi);
        this.tracciamento.evento('messaggi_qr_mostrati');
        await this.mostra({ titolo: 'Passaparola', testo: `${quanti === 1 ? 'L\'ultimo messaggio' : `Gli ultimi ${quanti} messaggi`}. Il compagno apre Uscite e tocca il simbolo del QR in alto.`, contenuto: testo });
      } else if (role === 'leggi') {
        const m = await this.modale.create({ component: LettoreQrComponent });
        await m.present();
        const { data } = await m.onDidDismiss<string | null>();
        if (!data) return;
        const letto = await this.qr.leggi(data);
        if (letto.tipo !== 'messaggi') return await this.ui.dici('Questo è un invito: aprilo dalla pagina Uscite.', 'warning', 4000);
        await riceviMessaggi(letto, this.uscite, this.ui, this.tracciamento);
      }
    } catch (e) { await this.ui.dici((e as Error).message, 'warning', 4000); }
  }
  private async mostra(p: { titolo: string; testo: string; contenuto: string; codice?: string }): Promise<void> { await (await this.modale.create({ component: MostraQrComponent, componentProps: p })).present(); }

  // ── inviti ──
  async invita(): Promise<void> {
    const u = this.u()!;
    const contenuto = await this.qr.invito(this.gid, u.codice, u.uscita);
    this.tracciamento.evento('invito_condiviso');
    await this.mostra({ titolo: 'Invita', testo: 'Inquadrano questo QR e sono dentro, anche senza rete.', contenuto, codice: `${u.codice.slice(0, 4)}-${u.codice.slice(4)}` });
  }
  async condividi(): Promise<void> {
    const u = this.u()!;
    const text = `Ciao! Partecipa a "${u.uscita.nome}" su ScoutSafe.\nCodice: ${u.codice.slice(0, 4)}-${u.codice.slice(4)}`;
    const url = this.qr.link(u.codice);
    this.tracciamento.evento('invito_condiviso');
    try { if (navigator.share) await navigator.share({ title: 'ScoutSafe', text, url }); else { await navigator.clipboard.writeText(`${text}\n${url}`); await this.ui.dici('Invito copiato'); } } catch { /* pannello chiuso */ }
  }

  // ── posizione ──
  async posizione(silenziosa = false): Promise<void> {
    try {
      const p = silenziosa ? await this.geo.getCurrentPosition() : await this.ui.attendi('Cerco la posizione…', () => this.geo.getCurrentPosition());
      this.mia.set(p);
      if (this.fai({ tipo: 'posizione', lat: p.lat, lng: p.lng, precisione: p.accuracy ?? 0 }) && !silenziosa) await this.ui.dici(`Posizione condivisa (precisione ${Math.round(p.accuracy ?? 0)} m)`);
    } catch (e) { if (!silenziosa) await this.ui.dici((e as Error).message, 'warning', 4500); }
  }
  async orienta(): Promise<void> { try { this.mia.set(await this.ui.attendi('Cerco la posizione…', () => this.geo.getCurrentPosition())); } catch (e) { await this.ui.dici((e as Error).message, 'warning', 4500); } }
  togliPosizione(): void { this.imposta(false); this.fai({ tipo: 'posizione_tolta' }); }
  imposta(si: boolean): void {
    this.segue.set(si);
    scrivi(this.chiaveSegue, [...leggi<string[]>(this.chiaveSegue, []).filter(x => x !== this.gid), ...(si ? [this.gid] : [])]);
    clearInterval(this.giro);
    if (si) this.avviaGiro();
  }
  private avviaGiro(): void {
    clearInterval(this.giro);
    const gira = () => { if (document.visibilityState === 'visible' && !this.u()?.rientrati) void this.posizione(true); };
    gira();
    this.giro = setInterval(gira, 5 * 60_000);
  }

  // ── sicurezza ──
  async sos(): Promise<void> {
    const r = await this.ui.chiedi('🆘 Lanciare un SOS?', 'Avvisa subito tutto il gruppo con la tua posizione. Se c\'è pericolo per la vita chiama PRIMA il 112.', [{ name: 'testo', placeholder: 'Cosa succede (facoltativo)', max: 200 }], 'LANCIA SOS');
    if (!r) return;
    // l'SOS non aspetta il GPS piu' di qualche secondo
    const p = await this.ui.attendi('Prendo la posizione…', () => Promise.race([this.geo.getCurrentPosition().catch(() => null), new Promise<null>(ok => setTimeout(() => ok(null), 8000))]));
    if (p) this.mia.set(p);
    if (!this.fai({ tipo: 'sos', testo: r['testo'] ?? '', ...(p ? { lat: p.lat, lng: p.lng } : {}) })) return;
    this.parte.set('programma');
    void this.contenuto()?.scrollToTop(200);
  }
  partito(s: Sos): boolean { return !this.u()?.inAttesa.has(s.id); }
  sms(s: Sos): string {
    const luogo = s.lat != null ? ` Posizione: https://maps.google.com/?q=${s.lat},${s.lng}` : '';
    return `sms:${this.u()!.uscita.emergenza.telefono}?&body=${encodeURIComponent(`SOS da "${this.u()!.uscita.nome}". ${s.testo}${luogo} (ScoutSafe)`)}`;
  }
  naviga(p: { lat?: number; lng?: number }): string { return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`; }
  chiudiSos(s: Sos): void { this.fai({ tipo: 'sos_chiuso', sos: s.id }); }
  puoChiudere(s: Sos): boolean { return s.uid === this.io() || this.capo(); }
  async appello(): Promise<void> { if (await this.ui.conferma('Fai l\'appello', 'Tutti ricevono una notifica e confermano di esserci. L\'appello precedente si azzera.', 'Avvia') && this.fai({ tipo: 'appello' })) this.parte.set('persone'); }
  presente(): void { if (this.fai({ tipo: 'presente', appello: this.u()!.appello!.id })) void this.ui.dici('Segnato: ci sei!'); }
  async rientrati(): Promise<void> { if (await this.ui.conferma('Rientrati tutti?', 'Conferma solo se ci siete proprio tutti. Le posizioni condivise vengono cancellate.', 'Sì, tutti')) { this.imposta(false); this.fai({ tipo: 'rientrati' }); } }

  // ── persone e materiale ──
  async persona(m: Membro): Promise<void> {
    if (!this.capo() || m.uid === this.io()) return;
    const f = await this.fogli.create({ header: m.nome, buttons: [...(m.ruolo === 'membro' ? [{ text: 'Nomina capo', role: 'capo' }] : []), { text: 'Togli dall\'uscita', role: 'destructive' }, { text: 'Annulla', role: 'cancel' }] });
    await f.present();
    const { role } = await f.onDidDismiss();
    if (role === 'capo') this.fai({ tipo: 'promuovi', uid: m.uid });
    if (role === 'destructive' && await this.ui.conferma('Togliere ' + m.nome + '?', 'Non vedrà più chat, posizioni e programma. Il codice di invito cambia: usa quello nuovo per gli altri.', 'Togli', true)) this.fai({ tipo: 'rimuovi', uid: m.uid });
  }
  aggiungiVoce(): void { if (this.voce.trim() && this.fai({ tipo: 'materiale_aggiungi', testo: this.voce })) this.voce = ''; }
  prendi(v: Voce): void { this.fai({ tipo: 'materiale_prendo', voce: v.id, prendo: v.chi !== this.io() }); }
  togliVoce(v: Voce): void { this.fai({ tipo: 'materiale_togli', voce: v.id }); }
  async lascia(): Promise<void> {
    const sola = this.u()!.membri.length === 1;
    if (!await this.ui.conferma('Lasciare l\'uscita?', sola ? 'Sei l\'unica persona: l\'uscita e la chat verranno cancellate.' : 'Non vedrai più chat e programma. Per rientrare servirà il codice.', 'Lascia', true)) return;
    if (this.fai({ tipo: 'esci' })) await this.router.navigateByUrl('/tabs/uscite', { replaceUrl: true });
  }
}
