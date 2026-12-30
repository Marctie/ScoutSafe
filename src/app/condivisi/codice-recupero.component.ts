import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';

@Component({
  selector: 'app-codice-recupero',
  standalone: true,
  imports: [IonicModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>Salva il codice di recupero</h2>
    <p class="aiuto">È l'unico modo per rientrare se dimentichi la password. Non lo rivedrai: scrivilo su carta o fai uno screenshot.</p>
    <p class="codice" id="codice-recupero">{{ codice() }}</p>
    <ion-button expand="block" fill="outline" (click)="copia()"><ion-icon slot="start" name="copy-outline"></ion-icon>{{ copiato() ? 'Copiato' : 'Copia' }}</ion-button>
    <ion-checkbox labelPlacement="end" justify="start" class="ion-margin-vertical" [(ngModel)]="salvato">L'ho salvato</ion-checkbox>
    <ion-button expand="block" [disabled]="!salvato" (click)="fatto.emit()">Continua</ion-button>`,
})
export class CodiceRecuperoComponent {
  readonly codice = input.required<string>();
  readonly fatto = output<void>();
  readonly copiato = signal(false);
  salvato = false;
  copia(): void { navigator.clipboard?.writeText(this.codice()).then(() => this.copiato.set(true)).catch(() => undefined); }
}
