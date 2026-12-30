import { Component, inject } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { UsciteService } from '../../services/uscite.service';

@Component({
  selector: 'app-tabs',
  standalone: true,
  imports: [IonicModule],
  // niente OnPush: bloccherebbe l'aggiornamento delle schede qui dentro quando finisce un'operazione
  template: `
    <ion-tabs><ion-tab-bar slot="bottom">
      <ion-tab-button tab="uscite"><ion-icon name="people-outline"></ion-icon><ion-label>Uscite</ion-label>@if (uscite.nonLetti()) { <ion-badge color="secondary">{{ uscite.nonLetti() }}</ion-badge> }</ion-tab-button>
      <ion-tab-button tab="setup"><ion-icon name="map-outline"></ion-icon><ion-label>Campo</ion-label></ion-tab-button>
      <ion-tab-button tab="risks"><ion-icon name="warning-outline"></ion-icon><ion-label>Rischi</ion-label></ion-tab-button>
      <ion-tab-button tab="knots"><ion-icon name="git-merge-outline"></ion-icon><ion-label>Nodi</ion-label></ion-tab-button>
      <ion-tab-button tab="report"><ion-icon name="document-text-outline"></ion-icon><ion-label>Rapporto</ion-label></ion-tab-button>
      <ion-tab-button tab="profile"><ion-icon name="person-circle-outline"></ion-icon><ion-label>Profilo</ion-label></ion-tab-button>
    </ion-tab-bar></ion-tabs>`,
})
export class TabsPage { readonly uscite = inject(UsciteService); }
