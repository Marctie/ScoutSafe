import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { IonicModule } from '@ionic/angular';
import { UiService } from '../../condivisi/ui.service';
import { AuthService } from '../../services/auth.service';
import { DispositivoService } from '../../services/dispositivo.service';
import { NotificheService } from '../../services/notifiche.service';
import { ScortaService } from '../../services/scorta.service';
import { TracciamentoService } from '../../services/tracciamento.service';

@Component({
  selector: 'app-guida',
  standalone: true,
  imports: [IonicModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-buttons slot="start"><ion-back-button defaultHref="/tabs/profile" text="Indietro"></ion-back-button></ion-buttons><ion-title>Installa e attiva</ion-title></ion-toolbar></ion-header>
    <ion-content><div class="pagina">
      <ion-segment [value]="chi()" (ionChange)="chi.set($any($event.detail.value))"><ion-segment-button value="android"><ion-label>Android</ion-label></ion-segment-button><ion-segment-button value="ios"><ion-label>iPhone / iPad</ion-label></ion-segment-button></ion-segment>
      <h2 style="margin-top:18px">1. Installa l'app</h2>
      @if (d.installata) { <p class="avviso">✅ Già installata su questo dispositivo.</p> }
      @if (chi() === 'android') {
        @if (d.installabile()) { <ion-button expand="block" (click)="installa()"><ion-icon slot="start" name="download-outline"></ion-icon>Installa adesso</ion-button> }
        <ol class="passi"><li>Apri il sito con <strong>Chrome</strong>.</li><li>Tocca i <strong>tre puntini ⋮</strong> in alto a destra.</li><li>Tocca <strong>Aggiungi a schermata Home</strong>, poi <strong>Installa</strong>.</li><li>Apri ScoutSafe dall'icona nuova.</li></ol>
      } @else {
        <ol class="passi"><li>Apri il sito con <strong>Safari</strong>.</li><li>Tocca <strong>Condividi</strong> (il quadrato con la freccia in su; se non lo vedi, prima i tre puntini).</li><li>Scorri e tocca <strong>Aggiungi alla schermata Home</strong>. Se c'è la voce <strong>Apri come app web</strong>, lasciala accesa.</li><li>Tocca <strong>Aggiungi</strong> e apri ScoutSafe <strong>dall'icona nuova</strong>.</li><li>Rifai l'accesso: l'app installata non eredita quello di Safari.</li></ol>
        <p class="aiuto">Le notifiche richiedono iOS 16.4 o successivo e funzionano solo dall'app installata.</p>
      }
      <h2>2. Attiva le notifiche</h2>
      @switch (n.stato()) {
        @case ('attive') { <p class="avviso">✅ Attive.</p><ion-button expand="block" fill="outline" (click)="prova()">Mandami una prova</ion-button> }
        @case ('spente') { @if (auth.utente()) { <ion-button expand="block" (click)="attiva()"><ion-icon slot="start" name="notifications-outline"></ion-icon>Attiva le notifiche</ion-button> } @else { <p class="aiuto">Prima accedi, poi torna qui.</p> } }
        @case ('negate') { <p class="avviso giallo">Le hai bloccate. Su Android: tieni premuta l'icona → Informazioni app → Notifiche. Su iPhone: Impostazioni → Notifiche → ScoutSafe.</p> }
        @case ('da_installare') { <p class="avviso giallo">Prima installa l'app (punto 1) e aprila dall'icona.</p> }
        @default { <p class="avviso giallo">Questo browser non supporta le notifiche.</p> }
      }
      <h2>3. Prima di partire</h2>
      @if (scorta.pronta()) { <p class="avviso" id="pronta">✅ App salvata sul telefono: si apre anche senza rete.</p> } @else if (scorta.serve) { <p class="avviso giallo">Sto salvando l'app sul telefono: {{ (scorta.quota() * 100).toFixed(0) }}%. Tienila aperta con la rete ancora un momento.</p> }
      <ol class="passi"><li>Con la rete, apri l'app e l'uscita: programma, chat e contatti restano sul telefono.</li><li>Guarda sulla mappa la zona dove andate, ingrandendola: resterà visibile anche senza rete.</li><li>Fai l'analisi dei rischi: ritroverai l'ultima.</li><li>Carica il telefono e porta una batteria.</li></ol>
      <p class="avviso">Senza rete funzionano GPS, mappe già viste, nodi, piano, chat in attesa e QR. Le notifiche no: hanno sempre bisogno di Internet.</p>
    </div></ion-content>`,
})
export class GuidaPage {
  readonly d = inject(DispositivoService);
  readonly n = inject(NotificheService);
  readonly auth = inject(AuthService);
  readonly scorta = inject(ScortaService);
  private ui = inject(UiService);
  readonly chi = signal<'android' | 'ios'>(this.d.ios ? 'ios' : 'android');
  constructor() { inject(TracciamentoService).evento('guida_aperta'); }
  async installa(): Promise<void> { if (await this.d.installa()) await this.ui.dici('Installata: cercala tra le tue app'); }
  async attiva(): Promise<void> { try { await this.n.attiva(); await this.ui.dici('Notifiche attive'); } catch (e) { await this.ui.errore(e); } }
  async prova(): Promise<void> { try { await this.n.prova(); await this.ui.dici('Inviata: arriva tra pochi secondi'); } catch (e) { await this.ui.errore(e); } }
}
