import { Component, effect, inject, untracked } from '@angular/core';
import { NavigationError, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { ToastController } from '@ionic/angular';
import { UiService } from './condivisi/ui.service';
import { DispositivoService } from './services/dispositivo.service';
import { AuthService } from './services/auth.service';
import { NotificheService } from './services/notifiche.service';
import { ScortaService } from './services/scorta.service';
import { TracciamentoService } from './services/tracciamento.service';
import { UsciteService } from './services/uscite.service';

@Component({ selector: 'app-root', template: '<ion-app><ion-router-outlet></ion-router-outlet></ion-app>', standalone: false })
export class AppComponent {
  private aggiornamenti = inject(SwUpdate);
  private proposta = false;
  private toast = inject(ToastController);
  private tracciamento = inject(TracciamentoService);

  constructor() {
    const scorta = inject(ScortaService);
    effect(() => { if (scorta.superata()) untracked(() => void this.proponi()); });
    const ui = inject(UiService), uscite = inject(UsciteService), dispositivo = inject(DispositivoService), notifiche = inject(NotificheService);
    this.tracciamento.evento('app_aperta', dispositivo.installata ? { installata: true } : {});
    addEventListener('appinstalled', () => this.tracciamento.evento('app_installata'));
    inject(Router).events.subscribe(e => { if (e instanceof NavigationError) this.tracciamento.errore(e.error, e.url); });
    addEventListener('error', e => { if (e.error) this.tracciamento.errore(e.error); });
    addEventListener('unhandledrejection', e => this.tracciamento.errore(e));
    addEventListener('online', () => void this.tracciamento.invia());
    // all'avvio, dopo l'accesso e dopo un cambio di password
    const auth = inject(AuthService);
    effect(() => { if (auth.utente()) untracked(() => void notifiche.controlla()); });

    let via = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { via = Date.now(); void this.tracciamento.invia(); return; }
      if (via && Date.now() - via > 30 * 60_000) this.tracciamento.evento('app_ripresa');
      void notifiche.controlla();
      if (this.aggiornamenti.isEnabled && navigator.onLine) this.aggiornamenti.checkForUpdate().catch(() => false);
    });
    effect(() => {
      const testo = uscite.avviso();
      if (testo) { void ui.dici(testo, 'warning', 6000); uscite.avviso.set(null); }
    });
    if (this.aggiornamenti.isEnabled) {
      this.aggiornamenti.versionUpdates.subscribe(e => { if (e.type === 'VERSION_READY') void this.proponi(); });
      // versione salvata a meta' e sparita dal sito: si prende la nuova in sottofondo. Niente ricariche automatiche: girerebbero a vuoto
      this.aggiornamenti.unrecoverable.subscribe(() => { if (navigator.onLine) this.aggiornamenti.checkForUpdate().catch(() => false); });
    }
  }
  private async proponi(): Promise<void> {
    if (this.proposta) return;
    this.proposta = true;
    const mostrato = (async () => {
      const avviso = await this.toast.create({ message: 'È pronta una versione nuova di ScoutSafe', position: 'top', color: 'dark', buttons: [{ text: 'Aggiorna', handler: () => location.reload() }, { text: 'Dopo', role: 'cancel' }] });
      await avviso.present();
      void avviso.onDidDismiss().then(() => { this.proposta = false; });
      return true;
    })().catch(() => false);
    // se nemmeno l'avviso riesce a comparire, alla pagina aperta mancano pezzi della versione vecchia: conviene passare subito alla nuova
    if (!(await Promise.race([mostrato, new Promise<boolean>(ok => setTimeout(() => ok(false), 5000))])) && navigator.onLine && document.visibilityState === 'visible') location.reload();
  }
}
