import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { MappaComponent } from '../../condivisi/mappa.component';
import { UiService } from '../../condivisi/ui.service';
import { CampoService } from '../../services/campo.service';
import { GeolocationService } from '../../services/geolocation.service';
import { UsciteService } from '../../services/uscite.service';
import { TIPI, TipoUscita, Uscita } from '../../uscite/logica';

/** Il campo data del telefono lavora in ora locale, senza fuso. */
const perCampo = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

@Component({
  selector: 'app-modulo-uscita',
  standalone: true,
  imports: [IonicModule, FormsModule, MappaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-buttons slot="start"><ion-back-button defaultHref="/tabs/uscite" text="Indietro"></ion-back-button></ion-buttons><ion-title>{{ gid ? 'Modifica uscita' : 'Nuova uscita' }}</ion-title></ion-toolbar></ion-header>
    <ion-content><form class="pagina modulo" (ngSubmit)="salva()">
      <ion-input name="nome" label="Nome dell'uscita *" labelPlacement="stacked" fill="outline" maxlength="60" placeholder="es. Uscita di reparto a Monte Livata" [(ngModel)]="nome"></ion-input>
      <ion-select name="tipo" label="Tipo" labelPlacement="stacked" fill="outline" interface="action-sheet" cancelText="Annulla" [(ngModel)]="tipo">
        @for (t of tipi; track t[0]) { <ion-select-option [value]="t[0]">{{ t[1] }}</ion-select-option> }
      </ion-select>
      <h2>Destinazione</h2>
      <ion-input name="dest" label="Dove andate *" labelPlacement="stacked" fill="outline" maxlength="120" placeholder="es. Rifugio, base scout, sentiero" [(ngModel)]="destinazione"></ion-input>
      <app-mappa [segni]="segni()" [toccabile]="true" (tocco)="punto.set($event)"></app-mappa>
      <p class="aiuto">Tocca la mappa per segnare il punto: servirà a ritrovarlo con il GPS, anche senza rete.</p>
      <div class="riga">
        <ion-button class="cresce" size="small" fill="outline" (click)="qui()">Sono già qui</ion-button>
        @if (campo.campo) { <ion-button class="cresce" size="small" fill="outline" (click)="dalCampo()">Usa il mio Campo</ion-button> }
        @if (punto()) { <ion-button class="cresce" size="small" fill="clear" color="danger" (click)="punto.set(null)">Togli punto</ion-button> }
      </div>
      <h2 style="margin-top:18px">Orari</h2>
      <ion-input type="datetime-local" name="ritrovo" label="Ritrovo *" labelPlacement="stacked" fill="outline" [(ngModel)]="ritrovo" (ionChange)="spostaRientro()"></ion-input>
      <ion-input name="luogo" label="Luogo di ritrovo" labelPlacement="stacked" fill="outline" maxlength="120" placeholder="es. Davanti alla sede" [(ngModel)]="luogoRitrovo"></ion-input>
      <ion-input type="datetime-local" name="rientro" label="Rientro previsto *" labelPlacement="stacked" fill="outline" [(ngModel)]="rientro"></ion-input>
      <p class="aiuto">Se un'ora dopo il rientro nessun capo ha confermato che siete tornati, arriva un avviso a tutti.</p>
      <h2>Contatto di emergenza</h2>
      <ion-input name="chi" label="Chi resta a casa e sa dove siete" labelPlacement="stacked" fill="outline" maxlength="60" [(ngModel)]="contatto"></ion-input>
      <ion-input type="tel" name="tel" label="Telefono" labelPlacement="stacked" fill="outline" maxlength="20" [(ngModel)]="telefono"></ion-input>
      <ion-textarea name="note" label="Note" labelPlacement="stacked" fill="outline" [autoGrow]="true" maxlength="2000" placeholder="Percorso, cosa portare, quota…" [(ngModel)]="note"></ion-textarea>
      @if (errore()) { <p class="avviso rosso" role="alert">{{ errore() }}</p> }
      <ion-button expand="block" type="submit">{{ gid ? 'Salva le modifiche' : 'Crea l\\'uscita' }}</ion-button>
    </form></ion-content>`,
})
export class ModuloUscitaPage implements OnInit {
  readonly campo = inject(CampoService);
  private uscite = inject(UsciteService);
  private geo = inject(GeolocationService);
  private ui = inject(UiService);
  private router = inject(Router);
  readonly gid = inject(ActivatedRoute).snapshot.paramMap.get('id');
  readonly tipi = Object.entries(TIPI) as [TipoUscita, string][];
  nome = ''; tipo: TipoUscita = 'uscita'; destinazione = ''; luogoRitrovo = ''; contatto = ''; telefono = ''; note = ''; ritrovo = ''; rientro = '';
  readonly punto = signal<{ lat: number; lng: number } | null>(null);
  readonly segni = computed(() => { const p = this.punto(); return p ? [{ ...p, testo: 'Destinazione' }] : []; });
  readonly errore = signal('');

  ngOnInit(): void {
    const u = this.gid ? this.uscite.vista(this.gid)?.uscita : null;
    const sabato = new Date();
    sabato.setDate(sabato.getDate() + ((6 - sabato.getDay() + 7) % 7 || 7));
    sabato.setHours(9, 0, 0, 0);
    this.ritrovo = perCampo(u?.ritrovo ?? sabato.getTime());
    this.rientro = perCampo(u?.rientro ?? sabato.getTime() + 32 * 3_600_000);
    if (!u) return;
    Object.assign(this, { nome: u.nome, tipo: u.tipo, destinazione: u.destinazione.nome, luogoRitrovo: u.luogoRitrovo, contatto: u.emergenza.nome, telefono: u.emergenza.telefono, note: u.note });
    if (u.destinazione.lat != null) this.punto.set({ lat: u.destinazione.lat, lng: u.destinazione.lng! });
  }
  /** Spostando il ritrovo oltre il rientro, il rientro lo segue. */
  spostaRientro(): void { if (this.ritrovo && this.ritrovo >= this.rientro) this.rientro = perCampo(new Date(this.ritrovo).getTime() + 8 * 3_600_000); }
  async qui(): Promise<void> { try { const p = await this.ui.attendi('Cerco la posizione…', () => this.geo.getCurrentPosition()); this.punto.set({ lat: +p.lat.toFixed(6), lng: +p.lng.toFixed(6) }); } catch (e) { await this.ui.dici((e as Error).message, 'warning', 4000); } }
  dalCampo(): void { const c = this.campo.campo!; this.punto.set({ lat: c.lat, lng: c.lng }); this.destinazione ||= c.name; }
  async salva(): Promise<void> {
    const uscita: Uscita = {
      nome: this.nome, tipo: this.tipo, destinazione: { nome: this.destinazione, ...(this.punto() ?? {}) }, ritrovo: new Date(this.ritrovo).getTime(), rientro: new Date(this.rientro).getTime(),
      luogoRitrovo: this.luogoRitrovo, emergenza: { nome: this.contatto, telefono: this.telefono }, note: this.note,
    };
    try {
      if (this.gid) this.uscite.fai(this.gid, { tipo: 'modifica', uscita });
      const gid = this.gid ?? this.uscite.crea(uscita);
      await this.router.navigateByUrl(`/tabs/uscite/${gid}`, { replaceUrl: true });
    } catch (e) { this.errore.set(e instanceof Error ? e.message : 'Controlla i dati.'); }
  }
}
