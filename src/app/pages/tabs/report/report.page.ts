import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonicModule } from '@ionic/angular';
import { UiService } from '../../../condivisi/ui.service';
import { AuthService } from '../../../services/auth.service';
import { CampoService } from '../../../services/campo.service';
import { PdfReportService } from '../../../services/pdf-report.service';
import { SessionService } from '../../../services/session.service';
import { TracciamentoService } from '../../../services/tracciamento.service';
import { colore, LIVELLI, voci } from '../risks/livelli';

@Component({
  selector: 'app-report',
  templateUrl: './report.page.html',
  standalone: true,
  imports: [CommonModule, FormsModule, IonicModule, RouterLink],
})
export class ReportPage {
  private auth = inject(AuthService);
  private sessionSvc = inject(SessionService);
  private pdfSvc = inject(PdfReportService);
  private ui = inject(UiService);
  private stato = inject(CampoService);
  private tracciamento = inject(TracciamentoService);
  readonly livelli = LIVELLI;
  readonly colore = colore;

  notes = '';
  today = new Date();
  private salvato = '';

  ionViewWillEnter() { this.today = new Date(); }

  get camp() { return this.stato.campo; }
  get knotResults() { return this.stato.nodi; }
  get risks() { return this.stato.rischi; }
  get hasData() { return this.camp && (this.knotResults.length > 0 || this.risks); }
  get riskItems() { return voci(this.risks); }
  /** "Salvato" vale solo finche' non cambia qualcosa. */
  private get firma() { return JSON.stringify([this.camp, this.knotResults.map(k => k.knot.id), this.risks?.updatedAt, this.notes]); }
  get saved() { return this.salvato === this.firma; }

  async save() {
    const user = this.auth.currentUser;
    if (!user || !this.camp) return;
    try {
      await this.sessionSvc.saveSession({
        userId: user.uid, createdAt: new Date(), camp: this.camp, knotQuery: this.stato.domanda ?? undefined, knotResults: this.knotResults,
        risks: this.risks ?? undefined, notes: this.notes,
      });
      this.salvato = this.firma;
      this.tracciamento.evento('rapporto_salvato');
      await this.ui.dici('Rapporto salvato nello storico');
    } catch {
      await this.ui.dici('Non salvato: la memoria del telefono è piena.', 'danger', 4500);
    }
  }
  async exportPdf() {
    if (!this.camp) return;
    try {
      await this.pdfSvc.generate({ camp: this.camp, createdAt: this.today, knotResults: this.knotResults, risks: this.risks, notes: this.notes });
      this.tracciamento.evento('pdf_esportato');
    } catch (e) { await this.ui.errore(e); }
  }
}
