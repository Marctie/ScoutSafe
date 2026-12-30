import { ChangeDetectionStrategy, Component, Input, OnInit, inject, signal } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import { QrService } from '../services/qr.service';

@Component({
  selector: 'app-mostra-qr',
  standalone: true,
  imports: [IonicModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>{{ titolo }}</ion-title><ion-buttons slot="end"><ion-button (click)="modale.dismiss()">Chiudi</ion-button></ion-buttons></ion-toolbar></ion-header>
    <ion-content class="ion-padding ion-text-center">
      <p>{{ testo }}</p>
      @if (immagine()) { <img class="qr" [src]="immagine()" [alt]="titolo"/> }
      @if (codice) { <p class="aiuto">Oppure detta il codice</p><p class="codice">{{ codice }}</p> }
    </ion-content>`,
})
export class MostraQrComponent implements OnInit {
  readonly modale = inject(ModalController);
  private qr = inject(QrService);
  @Input() titolo = '';
  @Input() testo = '';
  @Input() contenuto = '';
  @Input() codice = '';
  readonly immagine = signal('');
  async ngOnInit(): Promise<void> { this.immagine.set(await this.qr.immagine(this.contenuto)); }
}
