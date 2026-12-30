import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../condivisi/barra-stato.component';
import { UiService } from '../../condivisi/ui.service';
import { ApiService } from '../../services/api.service';
import { Letto, QrService } from '../../services/qr.service';
import { UsciteService } from '../../services/uscite.service';

/** Arrivo da un invito (link o QR). Con il programma dentro il QR si entra anche senza rete. */
@Component({
  selector: 'app-invito',
  standalone: true,
  imports: [IonicModule, DatePipe, BarraStatoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>Invito a un'uscita</ion-title></ion-toolbar></ion-header>
    <ion-content><app-barra-stato></app-barra-stato><div class="pagina">
      @if (invito(); as i) {
        @if (i.dati?.uscita; as u) {
          <ion-card><ion-card-content>
            <h2>{{ u.nome }}</h2>
            <p>📍 {{ u.destinazione.nome }}</p><p>🗓️ {{ u.ritrovo | date:'EEEE d MMMM, HH:mm' }}</p>@if (u.luogoRitrovo) { <p>🤝 {{ u.luogoRitrovo }}</p> }
          </ion-card-content></ion-card>
        } @else { <p class="codice">{{ i.codice }}</p> }
        <p class="aiuto">I partecipanti vedranno il tuo nome, i tuoi messaggi e la posizione solo se la condividi.</p>
        <ion-button expand="block" (click)="entra()">Partecipa</ion-button>
        <ion-button expand="block" fill="clear" (click)="via()">Non ora</ion-button>
      } @else { <p class="avviso rosso">Questo invito non è valido. Fatti dare il codice di 8 lettere e scrivilo in Uscite → Entra con un codice.</p><ion-button expand="block" (click)="via()">Vai alle uscite</ion-button> }
    </div></ion-content>`,
})
export class InvitoPage implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private qr = inject(QrService);
  private uscite = inject(UsciteService);
  private api = inject(ApiService);
  private ui = inject(UiService);
  readonly invito = signal<Extract<Letto, { tipo: 'invito' }> | null>(null);

  async ngOnInit(): Promise<void> {
    const s = this.route.snapshot;
    this.invito.set(await this.qr.leggiInvito(s.paramMap.get('codice') ?? '', s.queryParamMap.get('d')).catch(() => null));
  }
  async entra(): Promise<void> {
    const i = this.invito()!;
    try {
      let gid: string;
      if (i.dati && !this.api.online()) { this.uscite.entraDaInvito(i.dati); gid = i.dati.gid; }
      else {
        try { gid = await this.ui.attendi('Un momento…', () => this.uscite.entraConCodice(i.codice)); }
        catch (e) {
          // rete assente, o il capo non ha ancora avuto rete per registrare l'uscita: si entra lo stesso
          if (!i.dati || ((e as { stato?: number }).stato ?? 404) !== 404) throw e;
          this.uscite.entraDaInvito(i.dati);
          gid = i.dati.gid;
        }
      }
      await this.router.navigateByUrl(`/tabs/uscite/${gid}`, { replaceUrl: true });
    } catch (e) { await this.ui.errore(e); }
  }
  via(): void { void this.router.navigateByUrl('/tabs/uscite', { replaceUrl: true }); }
}
