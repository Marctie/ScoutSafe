import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../condivisi/barra-stato.component';
import { CodiceRecuperoComponent } from '../../condivisi/codice-recupero.component';
import { AuthService } from '../../services/auth.service';
import { dopoAccesso } from './dopo-accesso';

@Component({
  selector: 'app-registrati',
  standalone: true,
  imports: [IonicModule, FormsModule, RouterLink, BarraStatoComponent, CodiceRecuperoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <app-barra-stato></app-barra-stato>
      <div class="accesso">
        @if (codice()) {
          <app-codice-recupero [codice]="codice()" (fatto)="avanti()"></app-codice-recupero>
        } @else {
          <header><img src="icons/icon-192x192.png" alt=""/><h1>Crea il tuo account</h1><p class="aiuto">Serve la rete solo adesso: poi l'app si apre anche senza.</p></header>
          <form (ngSubmit)="crea()">
            <ion-input name="nome" label="Nome (lo vedranno i compagni di uscita)" labelPlacement="stacked" fill="outline" placeholder="es. Anna B." autocomplete="given-name" maxlength="40" [(ngModel)]="nome"></ion-input>
            <ion-input type="email" name="email" label="Email" labelPlacement="stacked" fill="outline" autocomplete="username" inputmode="email" [(ngModel)]="email"></ion-input>
            <ion-input type="password" name="password" label="Password (almeno 8 caratteri)" labelPlacement="stacked" fill="outline" autocomplete="new-password" [(ngModel)]="password"><ion-input-password-toggle slot="end"></ion-input-password-toggle></ion-input>
            <ion-checkbox name="consenso" labelPlacement="end" justify="start" class="ion-text-wrap" [(ngModel)]="consenso">Ho almeno 14 anni, oppure sta creando l'account un genitore, e accetto l'informativa</ion-checkbox>
            <p class="link" style="text-align:left;margin:6px 0 14px"><a href="assets/privacy.html" target="_blank" rel="noopener">Leggi l'informativa</a></p>
            @if (errore()) { <p class="avviso rosso" role="alert">{{ errore() }}</p> }
            <ion-button expand="block" type="submit" [disabled]="occupato()">@if (occupato()) { <ion-spinner slot="start"></ion-spinner> } Crea account</ion-button>
          </form>
          <p class="link">Hai già un account? <a routerLink="/auth/login">Accedi</a></p>
        }
      </div>
    </ion-content>`,
})
export class RegistratiPage {
  private auth = inject(AuthService);
  private router = inject(Router);
  nome = '';
  email = '';
  password = '';
  consenso = false;
  readonly errore = signal('');
  readonly occupato = signal(false);
  readonly codice = signal('');

  async crea(): Promise<void> {
    if (this.occupato()) return;
    const manca = this.nome.trim().length < 2 ? 'Scrivi il tuo nome (almeno 2 lettere).' : !/^\S+@\S+\.\S+$/.test(this.email.trim()) ? 'Controlla l\'indirizzo email.'
      : this.password.length < 8 ? 'La password deve avere almeno 8 caratteri.' : !this.consenso ? 'Per continuare serve la spunta sull\'informativa.' : '';
    this.errore.set(manca);
    if (manca) return;
    this.occupato.set(true);
    try {
      const { codiceRecupero } = await this.auth.registra({ nome: this.nome, email: this.email, password: this.password, consenso: this.consenso });
      this.password = '';
      this.codice.set(codiceRecupero!);
    } catch (e) {
      this.errore.set(e instanceof Error ? e.message : 'Registrazione non riuscita.');
    } finally { this.occupato.set(false); }
  }
  avanti(): Promise<void> { return dopoAccesso(this.router); }
}
