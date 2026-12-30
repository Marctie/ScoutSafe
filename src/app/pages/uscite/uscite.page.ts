import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonicModule, ModalController } from '@ionic/angular';
import { BarraStatoComponent } from '../../condivisi/barra-stato.component';
import { LettoreQrComponent } from '../../condivisi/lettore-qr.component';
import { UiService } from '../../condivisi/ui.service';
import { NotificheService } from '../../services/notifiche.service';
import { QrService } from '../../services/qr.service';
import { UsciteService, Vista } from '../../services/uscite.service';
import { codiceValido, normalizzaCodice, TIPI } from '../../uscite/logica';
import { riceviMessaggi } from './passaparola';
import { TracciamentoService } from '../../services/tracciamento.service';

@Component({
  selector: 'app-uscite',
  standalone: true,
  imports: [IonicModule, RouterLink, DatePipe, BarraStatoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>Uscite</ion-title><ion-buttons slot="end"><ion-button aria-label="Inquadra un QR" (click)="inquadra()"><ion-icon slot="icon-only" name="qr-code-outline"></ion-icon></ion-button></ion-buttons></ion-toolbar></ion-header>
    <ion-content>
      <app-barra-stato></app-barra-stato>
      <ion-refresher slot="fixed" (ionRefresh)="aggiorna($event)"><ion-refresher-content></ion-refresher-content></ion-refresher>
      <div class="pagina">
        @if (uscite.tutte().length && (notifiche.stato() === 'spente' || notifiche.stato() === 'da_installare')) {
          <div class="avviso giallo">
            @if (notifiche.stato() === 'spente') { Attiva le notifiche: senza, non sai se qualcuno scrive o lancia un SOS.<br/><ion-button size="small" (click)="attiva()">Attiva le notifiche</ion-button> }
            @else { Su iPhone le notifiche arrivano solo installando l'app sulla schermata Home.<br/><ion-button size="small" routerLink="/guida">Vedi come si fa</ion-button> }
          </div>
        }
        @for (u of uscite.tutte(); track u.id) {
          <ion-card button [routerLink]="['/tabs/uscite', u.id]"><ion-card-content>
            <div class="riga"><div class="cresce">
              <h2>{{ u.uscita.nome }}</h2>
              <p>📍 {{ u.uscita.destinazione.nome }}</p>
              <p>🗓️ {{ u.uscita.ritrovo | date:'EEE d MMM, HH:mm' }} · {{ tipi[u.uscita.tipo] }} · {{ u.membri.length === 1 ? '1 persona' : u.membri.length + ' persone' }}</p>
            </div>
            @if (sosAperto(u)) { <ion-badge color="danger">SOS</ion-badge> } @else if (u.nonLetti) { <ion-badge color="secondary">{{ u.nonLetti }}</ion-badge> }
            </div>
            <p class="aiuto">{{ quando(u) }}{{ u.locale ? ' · salvata sul telefono, partirà con la rete' : '' }}</p>
          </ion-card-content></ion-card>
        } @empty {
          <div class="vuoto"><div class="grande">🥾</div><h2>Nessuna uscita</h2><p class="aiuto">Creane una con destinazione, orari e materiale, poi invita il gruppo. Avrete chat, appello, posizioni e SOS.</p></div>
        }
        <ion-button expand="block" routerLink="/tabs/uscite/nuova"><ion-icon slot="start" name="add-outline"></ion-icon>Crea un'uscita</ion-button>
        <ion-button expand="block" fill="outline" (click)="codice()"><ion-icon slot="start" name="key-outline"></ion-icon>Entra con un codice</ion-button>
        <ion-button expand="block" fill="outline" (click)="inquadra()"><ion-icon slot="start" name="qr-code-outline"></ion-icon>Inquadra un QR (anche senza rete)</ion-button>
      </div>
    </ion-content>`,
})
export class UscitePage {
  readonly uscite = inject(UsciteService);
  readonly notifiche = inject(NotificheService);
  private ui = inject(UiService);
  private router = inject(Router);
  private modale = inject(ModalController);
  private qr = inject(QrService);
  private tracciamento = inject(TracciamentoService);
  readonly tipi = TIPI;

  sosAperto(u: Vista): boolean { return u.sos.some(s => !s.chiuso); }
  quando(u: Vista): string {
    const ora = Date.now(), { ritrovo, rientro } = u.uscita;
    if (u.rientrati) return '✅ Conclusa, rientrati tutti';
    if (ora > rientro) return '⏰ Rientro passato: un capo deve confermare che siete tornati';
    if (ora >= ritrovo) return '🟢 In corso';
    const ore = (ritrovo - ora) / 3_600_000;
    return ore < 1 ? 'Si parte tra meno di un\'ora' : ore < 24 ? `Si parte tra ${Math.round(ore)} ore` : `Si parte tra ${Math.round(ore / 24)} giorni`;
  }
  async aggiorna(e: Event): Promise<void> { await this.uscite.sincronizza(); (e.target as HTMLIonRefresherElement).complete(); }
  async attiva(): Promise<void> { try { await this.notifiche.attiva(); await this.ui.dici('Notifiche attive'); } catch (e) { await this.ui.errore(e); } }
  async codice(): Promise<void> {
    const r = await this.ui.chiedi('Entra con un codice', 'Le 8 lettere e cifre che ti ha dato chi ha creato l\'uscita.', [{ name: 'codice', placeholder: 'ABCD2345', max: 12 }], 'Entra');
    if (!r) return;
    const c = normalizzaCodice(r['codice'] ?? '');
    if (!codiceValido(c)) return this.ui.dici('Il codice ha 8 caratteri (niente zero, uno, i, elle, o).', 'warning', 4000);
    try { await this.router.navigate(['/tabs/uscite', await this.ui.attendi('Un momento…', () => this.uscite.entraConCodice(c))]); } catch (e) { await this.ui.errore(e); }
  }
  async inquadra(): Promise<void> {
    const m = await this.modale.create({ component: LettoreQrComponent });
    await m.present();
    const { data } = await m.onDidDismiss<string | null>();
    if (!data) return;
    try {
      const letto = await this.qr.leggi(data);
      if (letto.tipo === 'invito') await this.router.navigateByUrl(data.slice(data.indexOf('#') + 1));
      else await riceviMessaggi(letto, this.uscite, this.ui, this.tracciamento);
    } catch (e) { await this.ui.dici((e as Error).message, 'warning', 4000); }
  }
}
