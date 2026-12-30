import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../condivisi/barra-stato.component';
import { UiService } from '../../condivisi/ui.service';
import { AuthService } from '../../services/auth.service';
import { dopoAccesso } from './dopo-accesso';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [IonicModule, FormsModule, RouterLink, BarraStatoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <app-barra-stato></app-barra-stato>
      <div class="accesso">
        <header><img src="icons/icon-192x192.png" alt=""/><h1>ScoutSafe</h1><p class="aiuto">Campi e uscite in sicurezza, anche senza rete</p></header>
        <form (ngSubmit)="entra()">
          <ion-input type="email" name="email" label="Email" labelPlacement="stacked" fill="outline" autocomplete="username" inputmode="email" [(ngModel)]="email" required></ion-input>
          <ion-input type="password" name="password" label="Password" labelPlacement="stacked" fill="outline" autocomplete="current-password" [(ngModel)]="password" required><ion-input-password-toggle slot="end"></ion-input-password-toggle></ion-input>
          @if (errore()) { <p class="avviso rosso" role="alert">{{ errore() }}</p> }
          <ion-button expand="block" type="submit" [disabled]="occupato()">@if (occupato()) { <ion-spinner slot="start"></ion-spinner> } Accedi</ion-button>
        </form>
        <p class="link">Prima volta? <a routerLink="/auth/registrati">Crea il tuo account</a></p>
        <p class="link"><a routerLink="/auth/recupera">Password dimenticata</a> · <a routerLink="/guida">Come si installa</a></p>
      </div>
    </ion-content>`,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);
  private ui = inject(UiService);
  email = '';
  password = '';
  readonly errore = signal('');
  readonly occupato = signal(false);

  async entra(): Promise<void> {
    if (this.occupato()) return;
    if (!this.email.trim() || !this.password) { this.errore.set('Scrivi email e password.'); return; }
    this.occupato.set(true);
    this.errore.set('');
    try {
      await this.auth.accedi(this.email, this.password);
      this.password = '';
      await dopoAccesso(this.router);
    } catch (e) {
      this.errore.set(e instanceof Error ? e.message : 'Accesso non riuscito.');
      if (!(e instanceof Error)) await this.ui.errore(e);
    } finally { this.occupato.set(false); }
  }
}
