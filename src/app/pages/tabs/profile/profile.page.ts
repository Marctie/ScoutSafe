import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../../condivisi/barra-stato.component';
import { consegna } from '../../../condivisi/file';
import { UiService } from '../../../condivisi/ui.service';
import { ScoutSession } from '../../../models/session.model';
import { AuthService } from '../../../services/auth.service';
import { DispositivoService } from '../../../services/dispositivo.service';
import { NotificheService } from '../../../services/notifiche.service';
import { SessionService } from '../../../services/session.service';
import { TracciamentoService } from '../../../services/tracciamento.service';
import { UsciteService } from '../../../services/uscite.service';
import { VERSIONE } from '../../../versione';
import { peggiore } from '../risks/livelli';

@Component({
  selector: 'app-profile',
  standalone: true,
  imports: [IonicModule, RouterLink, DatePipe, BarraStatoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>Profilo</ion-title></ion-toolbar></ion-header>
    <ion-content><app-barra-stato></app-barra-stato><div class="pagina">
      <ion-card><ion-card-content>
        <h2>{{ auth.utente()?.nome }}</h2><p class="aiuto">{{ auth.utente()?.email }}</p>
        <p class="aiuto">Rapporti salvati: {{ sessioni().length }} · con rischio alto: {{ alti() }}@if (sessioni()[0]; as s) { <br/>Ultimo: {{ s.camp.name }}, {{ s.createdAt | date:'d MMMM y' }} }</p>
      </ion-card-content></ion-card>
      <ion-card><ion-list lines="full">
        <ion-item button routerLink="/guida"><ion-icon slot="start" name="download-outline" color="primary"></ion-icon><ion-label><h3>Installa l'app e notifiche</h3><p>{{ d.installata ? 'Installata' : 'Non ancora installata' }}</p></ion-label></ion-item>
        <ion-item [button]="n.stato() !== 'non_supportate'" [detail]="false" (click)="notifiche()"><ion-icon slot="start" name="notifications-outline" color="primary"></ion-icon><ion-label><h3>Notifiche</h3><p>{{ statoNotifiche[n.stato()] }}</p></ion-label></ion-item>
        <ion-item button href="assets/manuale-utente.html" target="_blank"><ion-icon slot="start" name="book-outline" color="primary"></ion-icon><ion-label>Manuale (anche senza rete)</ion-label></ion-item>
        <ion-item button routerLink="/tabs/history"><ion-icon slot="start" name="time-outline" color="primary"></ion-icon><ion-label>Storico dei rapporti</ion-label></ion-item>
      </ion-list></ion-card>
      <h2>Account</h2>
      <ion-card><ion-list lines="full">
        <ion-item button (click)="password()"><ion-icon slot="start" name="key-outline" color="primary"></ion-icon><ion-label>Cambia password</ion-label></ion-item>
        <ion-item button (click)="codice()"><ion-icon slot="start" name="shield-checkmark-outline" color="primary"></ion-icon><ion-label><h3>Nuovo codice di recupero</h3><p>Il precedente smette di valere</p></ion-label></ion-item>
        <ion-item button (click)="elimina()"><ion-icon slot="start" name="trash-outline" color="danger"></ion-icon><ion-label color="danger">Elimina l'account</ion-label></ion-item>
      </ion-list></ion-card>
      <h2>Rapporti su questo telefono</h2>
      <div class="riga"><ion-button class="cresce" fill="outline" [disabled]="!sessioni().length" (click)="esporta()">Esporta backup</ion-button>
        <input #file type="file" accept="application/json,.json" hidden (change)="importa($event)"/><ion-button class="cresce" fill="outline" (click)="file.click()">Importa backup</ion-button></div>
      <ion-button expand="block" fill="clear" color="danger" [disabled]="!sessioni().length" (click)="svuota()">Svuota lo storico</ion-button>
      <ion-button expand="block" (click)="esci()"><ion-icon name="log-out-outline" slot="start"></ion-icon>Esci</ion-button>
      <p class="aiuto ion-text-center">ScoutSafe {{ versione }} · <a href="assets/privacy.html" target="_blank" rel="noopener">Informativa</a></p>
    </div></ion-content>`,
})
export class ProfilePage {
  readonly auth = inject(AuthService);
  readonly d = inject(DispositivoService);
  readonly n = inject(NotificheService);
  private uscite = inject(UsciteService);
  private salvate = inject(SessionService);
  private ui = inject(UiService);
  private router = inject(Router);
  private tracciamento = inject(TracciamentoService);
  readonly versione = VERSIONE;
  readonly statoNotifiche = { attive: 'Attive · tocca per spegnerle', spente: 'Spente · tocca per attivarle', negate: 'Bloccate: vedi la guida', da_installare: 'Prima installa l\'app', non_supportate: 'Non supportate da questo browser' };
  readonly sessioni = signal<ScoutSession[]>([]);
  readonly alti = computed(() => this.sessioni().filter(s => s.risks && peggiore(s.risks) === 'alto').length);
  private get uid() { return this.auth.currentUser?.uid ?? ''; }

  ionViewWillEnter(): void { void this.carica(); }
  private async carica(): Promise<void> { this.sessioni.set(await this.salvate.getUserSessions(this.uid)); }

  async notifiche(): Promise<void> {
    const s = this.n.stato();
    if (s === 'negate' || s === 'da_installare') { await this.router.navigateByUrl('/guida'); return; }
    if (s === 'non_supportate') return;
    try {
      if (s === 'attive') { if (await this.ui.conferma('Spegnere le notifiche?', 'Non saprai se qualcuno scrive, fa l\'appello o lancia un SOS.', 'Spegni', true)) await this.n.disattiva(); }
      else { await this.n.attiva(); await this.ui.dici('Notifiche attive'); }
    } catch (e) { await this.ui.errore(e); }
  }
  async password(): Promise<void> {
    const r = await this.ui.chiedi('Cambia password', 'Gli altri dispositivi collegati dovranno rientrare.', [{ name: 'attuale', placeholder: 'Password attuale', type: 'password' }, { name: 'nuova', placeholder: 'Nuova (almeno 8 caratteri)', type: 'password' }]);
    if (!r) return;
    try { await this.ui.attendi('Un momento…', () => this.auth.cambiaPassword(r['attuale'], r['nuova'])); await this.ui.dici('Password cambiata'); } catch (e) { await this.ui.errore(e); }
  }
  async codice(): Promise<void> {
    const r = await this.ui.chiedi('Nuovo codice di recupero', 'Conferma con la password.', [{ name: 'password', placeholder: 'Password', type: 'password' }]);
    if (!r) return;
    try { await this.ui.conferma('Scrivilo su carta', await this.ui.attendi('Un momento…', () => this.auth.nuovoCodice(r['password'])), 'L\'ho salvato'); } catch (e) { await this.ui.errore(e); }
  }
  async elimina(): Promise<void> {
    const r = await this.ui.chiedi('Eliminare l\'account?', 'Esci da tutte le uscite e i tuoi dati di accesso vengono cancellati. Non si può annullare.', [{ name: 'password', placeholder: 'Password', type: 'password' }], 'Elimina');
    if (!r) return;
    const uid = this.uid;
    try { await this.ui.attendi('Un momento…', () => this.auth.elimina(r['password'])); await this.n.scollega(); this.uscite.dimentica(uid); this.ricomincia(); } catch (e) { await this.ui.errore(e); }
  }
  async esci(): Promise<void> {
    const n = this.uscite.inCoda();
    if (!await this.ui.conferma('Uscire?', n ? `Ci sono ${n} azioni non ancora inviate: uscendo vanno perse. Meglio aspettare la rete.` : 'Per rientrare servirà la rete.', 'Esci', n > 0)) return;
    const uid = this.uid;
    await this.ui.attendi('Un momento…', async () => this.auth.esci(await this.n.scollega()));
    this.uscite.dimentica(uid);
    this.ricomincia();
  }
  /** Si riparte da zero: in memoria non deve restare niente di chi e' uscito. */
  private ricomincia(): void { location.hash = '#/auth/login'; location.reload(); }
  async svuota(): Promise<void> {
    if (!await this.ui.conferma('Svuota storico', 'Elimini tutti i rapporti salvati su questo telefono. Non si può annullare.', 'Elimina tutto', true)) return;
    const n = this.sessioni().length;
    for (const s of this.sessioni()) if (s.id) await this.salvate.deleteSession(s.id);
    this.tracciamento.evento('storico_svuotato', { sessioni: n });
    await this.carica();
  }
  async esporta(): Promise<void> {
    await consegna(new Blob([this.salvate.exportBackup(this.uid)], { type: 'application/json' }), `scoutsafe_backup_${new Date().toISOString().slice(0, 10)}.json`);
    this.tracciamento.evento('backup_esportato');
  }
  async importa(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    if (!file) return;
    try {
      const n = await this.salvate.importBackup(await file.text(), this.uid);
      await this.carica();
      this.tracciamento.evento(n ? 'backup_importato' : 'backup_non_valido', n ? { sessioni: n } : {});
      await this.ui.dici(n ? `Rapporti importati: ${n}` : 'Nel file non ci sono rapporti validi', n ? 'success' : 'warning');
    } catch {
      this.tracciamento.evento('backup_non_valido');
      await this.ui.dici('File non valido: backup non importato', 'danger', 4000);
    } finally { input.value = ''; }
  }
}
