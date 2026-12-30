import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { BarraStatoComponent } from '../../../condivisi/barra-stato.component';
import { CampoService } from '../../../services/campo.service';
import { DatiNonDisponibili, EnvironmentalRiskService, RiskLevel } from '../../../services/environmental-risk.service';
import { TracciamentoService } from '../../../services/tracciamento.service';
import { LIVELLI, peggiore, voci } from './livelli';

@Component({
  selector: 'app-risks',
  templateUrl: './risks.page.html',
  standalone: true,
  imports: [CommonModule, IonicModule, RouterLink, BarraStatoComponent],
})
export class RisksPage {
  private riskSvc = inject(EnvironmentalRiskService);
  private stato = inject(CampoService);
  private tracciamento = inject(TracciamentoService);
  loading = false;
  error = '';

  get camp() { return this.stato.campo; }
  get assessment() { return this.stato.rischi; }
  get riskItems() { return voci(this.assessment); }
  /** Oltre 12 ore la previsione va rifatta. */
  get vecchia(): boolean { return !!this.assessment && Date.now() - this.assessment.updatedAt.getTime() > 12 * 3_600_000; }

  async analyze() {
    const c = this.camp;
    if (!c || this.loading) return;
    this.loading = true;
    this.error = '';
    try {
      if (!navigator.onLine) throw new DatiNonDisponibili();
      const r = await this.riskSvc.assess(c.lat, c.lng);
      // dati arrivati a meta': meglio tenere l'ultima analisi completa, dicendolo
      const manca = (x: typeof r) => voci(x).some(v => v.level === 'sconosciuto');
      if (manca(r) && this.assessment && !manca(this.assessment)) throw new DatiNonDisponibili();
      this.stato.salvaRischi(r);
      this.tracciamento.evento('rischi_analizzati', { livello: peggiore(r) });
    } catch (e) {
      if (!(e instanceof DatiNonDisponibili)) this.tracciamento.errore(e);
      this.tracciamento.evento('rischi_falliti');
      this.error = 'I dati non sono arrivati: i rischi NON sono stati valutati. ' + (this.assessment ? 'Sotto vedi l\'ultima analisi salvata: controlla la data.' : 'Riprova con la rete e, intanto, guarda il cielo e i bollettini ufficiali.');
    } finally {
      this.loading = false;
    }
  }
  levelLabel(l: RiskLevel): string { return LIVELLI[l]; }
}
