import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../../condivisi/barra-stato.component';
import { MappaComponent } from '../../../condivisi/mappa.component';
import { UiService } from '../../../condivisi/ui.service';
import { CampoService } from '../../../services/campo.service';
import { GeolocationService } from '../../../services/geolocation.service';
import { TracciamentoService } from '../../../services/tracciamento.service';

const numero = (v: string | number) => (String(v).trim() === '' ? NaN : Number(String(v).replace(',', '.')));

@Component({
  selector: 'app-setup',
  standalone: true,
  imports: [IonicModule, FormsModule, BarraStatoComponent, MappaComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>Il mio campo</ion-title></ion-toolbar></ion-header>
    <ion-content><app-barra-stato></app-barra-stato><form class="pagina modulo" (ngSubmit)="salva()">
      <ion-input name="nome" label="Nome del campo" labelPlacement="stacked" fill="outline" maxlength="60" placeholder="es. Campo Monte Verde" [(ngModel)]="nome"></ion-input>
      <ion-button expand="block" type="button" (click)="gps()"><ion-icon name="location-outline" slot="start"></ion-icon>Usa la mia posizione</ion-button>
      <p class="aiuto">Il GPS funziona anche senza rete: all'aperto può servire qualche secondo in più. Oppure tocca la mappa.</p>
      <app-mappa [segni]="segni()" [toccabile]="true" (tocco)="metti($event.lat, $event.lng)"></app-mappa>
      <div class="riga" style="margin-top:14px">
        <ion-input class="cresce" name="lat" label="Latitudine" labelPlacement="stacked" fill="outline" inputmode="text" [(ngModel)]="lat" (ionBlur)="ridisegna()"></ion-input>
        <ion-input class="cresce" name="lng" label="Longitudine" labelPlacement="stacked" fill="outline" inputmode="text" [(ngModel)]="lng" (ionBlur)="ridisegna()"></ion-input>
      </div>
      <ion-button expand="block" type="submit"><ion-icon name="checkmark-outline" slot="start"></ion-icon>Salva campo</ion-button>
    </form></ion-content>`,
})
export class SetupPage {
  private campo = inject(CampoService);
  private geo = inject(GeolocationService);
  private ui = inject(UiService);
  private tracciamento = inject(TracciamentoService);
  nome = this.campo.campo?.name ?? '';
  lat: string | number = this.campo.campo?.lat ?? '';
  lng: string | number = this.campo.campo?.lng ?? '';
  readonly punto = signal(this.campo.campo ? { lat: this.campo.campo.lat, lng: this.campo.campo.lng } : null);
  readonly segni = computed(() => { const p = this.punto(); return p ? [{ ...p, testo: 'Campo' }] : []; });

  metti(lat: number, lng: number): void { this.lat = lat; this.lng = lng; this.punto.set({ lat, lng }); }
  ridisegna(): void {
    const lat = numero(this.lat), lng = numero(this.lng);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) this.punto.set({ lat, lng });
  }
  async gps(): Promise<void> {
    try {
      const p = await this.ui.attendi('Cerco la posizione…', () => this.geo.getCurrentPosition());
      this.metti(+p.lat.toFixed(6), +p.lng.toFixed(6));
      this.tracciamento.evento('gps_rilevato');
      await this.ui.dici(`Posizione trovata (precisione circa ${Math.round(p.accuracy ?? 0)} m)`);
    } catch (e) {
      this.tracciamento.evento('gps_fallito');
      await this.ui.dici((e as Error).message, 'warning', 4500);
    }
  }
  async salva(): Promise<void> {
    const lat = numero(this.lat), lng = numero(this.lng), name = this.nome.trim();
    if (name.length < 3) return this.ui.dici('Dai un nome al campo (almeno 3 lettere).', 'warning');
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return this.ui.dici('Manca la posizione: usa il GPS o tocca la mappa.', 'warning', 3500);
    this.punto.set({ lat, lng });
    this.campo.salvaCampo({ name, lat, lng });
    this.tracciamento.evento('campo_salvato');
    await this.ui.dici('Campo salvato: ora puoi analizzare i rischi');
  }
}
