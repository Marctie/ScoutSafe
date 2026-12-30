import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScortaService } from '../services/scorta.service';
import { ApiService } from '../services/api.service';
import { UsciteService } from '../services/uscite.service';

/** Striscia in cima: senza rete, azioni in attesa, accesso da rifare. */
@Component({
  selector: 'app-barra-stato',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (api.sessioneScaduta()) { <a class="barra rossa" routerLink="/auth/login">Accesso scaduto: tocca per rientrare. Nel frattempo tutto resta salvato qui.</a> }
    @else if (!api.online() && scorta.serve && !scorta.pronta()) { <div class="barra" role="status">📴 Senza rete · l'app non era ancora salvata tutta: qualche parte può mancare finché non torna la rete</div> }
    @else if (scorta.serve && !scorta.pronta()) { <div class="barra chiara" role="status">Salvo l'app per l'uso senza rete: {{ (scorta.quota() * 100).toFixed(0) }}%</div> }
    @else if (!api.online()) { <div class="barra" role="status">📴 Senza rete · l'app continua a funzionare{{ uscite.inCoda() ? ' · da inviare: ' + uscite.inCoda() : '' }}</div> }
    @else if (uscite.inCoda()) { <div class="barra chiara" role="status">Invio in corso: {{ uscite.inCoda() }}…</div> }
    @else if (salvataQui) { <div class="barra chiara" role="status">✅ App salvata: si apre anche senza rete</div> }`,
})
export class BarraStatoComponent {
  readonly api = inject(ApiService);
  readonly scorta = inject(ScortaService);
  readonly uscite = inject(UsciteService);
  /** Il salvataggio e' finito con questa pagina aperta: la striscia resta, altrimenti i tasti si spostano sotto il dito. */
  readonly salvataQui = this.scorta.serve && !this.scorta.pronta();
}
