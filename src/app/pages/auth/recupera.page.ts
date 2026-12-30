import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { CodiceRecuperoComponent } from '../../condivisi/codice-recupero.component';
import { AuthService } from '../../services/auth.service';
import { dopoAccesso } from './dopo-accesso';

@Component({
  selector: 'app-recupera',
  standalone: true,
  imports: [IonicModule, FormsModule, RouterLink, CodiceRecuperoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <div class="accesso">
        @if (nuovoCodice()) {
          <p class="avviso">Password cambiata. Il vecchio codice non vale più: questo è il nuovo.</p>
          <app-codice-recupero [codice]="nuovoCodice()" (fatto)="avanti()"></app-codice-recupero>
        } @else {
          <header><h1>Password dimenticata</h1><p class="aiuto">Usa il codice di recupero ricevuto alla registrazione.</p></header>
          <form (ngSubmit)="invia()">
            <ion-input type="email" name="email" label="Email" labelPlacement="stacked" fill="outline" autocomplete="username" [(ngModel)]="email"></ion-input>
            <ion-input name="codice" label="Codice di recupero" labelPlacement="stacked" fill="outline" placeholder="XXXX-XXXX-XXXX-XXXX" autocapitalize="characters" autocomplete="off" [(ngModel)]="codice"></ion-input>
            <ion-input type="password" name="password" label="Nuova password (almeno 8 caratteri)" labelPlacement="stacked" fill="outline" autocomplete="new-password" [(ngModel)]="password"><ion-input-password-toggle slot="end"></ion-input-password-toggle></ion-input>
            @if (errore()) { <p class="avviso rosso" role="alert">{{ errore() }}</p> }
            <ion-button expand="block" type="submit" [disabled]="occupato()">Cambia password ed entra</ion-button>
          </form>
          <p class="link"><a routerLink="/auth/login">Torna all'accesso</a></p>
        }
      </div>
    </ion-content>`,
})
export class RecuperaPage {
  private auth = inject(AuthService);
  private router = inject(Router);
  email = ''; codice = ''; password = '';
  readonly errore = signal('');
  readonly occupato = signal(false);
  readonly nuovoCodice = signal('');
  async invia(): Promise<void> {
    this.occupato.set(true);
    this.errore.set('');
    try { this.nuovoCodice.set((await this.auth.recupera(this.email, this.codice, this.password)).codiceRecupero!); } catch (e) { this.errore.set(e instanceof Error ? e.message : 'Operazione non riuscita.'); } finally { this.occupato.set(false); }
  }
  avanti(): Promise<void> { return dopoAccesso(this.router); }
}
