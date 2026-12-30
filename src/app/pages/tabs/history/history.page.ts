import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { AlertController, IonicModule, ToastController } from '@ionic/angular';
import { TracciamentoService } from '../../../services/tracciamento.service';
import { colore, LIVELLI, voci } from '../risks/livelli';
import { AuthService } from '../../../services/auth.service';
import { SessionService } from '../../../services/session.service';
import { PdfReportService } from '../../../services/pdf-report.service';
import { ScoutSession } from '../../../models/session.model';

@Component({
  selector: 'app-history',
  templateUrl: './history.page.html',
  standalone: true,
  imports: [CommonModule, IonicModule]
})
export class HistoryPage {
  private auth = inject(AuthService);
  private sessionSvc = inject(SessionService);
  private pdfSvc = inject(PdfReportService);
  private alertCtrl = inject(AlertController);
  private toast = inject(ToastController);
  private tracciamento = inject(TracciamentoService);
  readonly livelli = LIVELLI;
  readonly colore = colore;
  readonly voci = voci;

  sessions: ScoutSession[] = [];
  loading = false;
  expanded: string | null = null;

  ionViewWillEnter() { this.load(); }

  async load() {
    const user = this.auth.currentUser;
    if (!user) return;
    this.loading = true;
    try {
      this.sessions = await this.sessionSvc.getUserSessions(user.uid);
    } catch {
      const t = await this.toast.create({ message: 'Errore nel caricamento storico', duration: 2000, color: 'danger' });
      t.present();
    } finally {
      this.loading = false;
    }
  }

  toggle(id: string) {
    this.expanded = this.expanded === id ? null : id;
  }

  async deleteSession(session: ScoutSession) {
    const alert = await this.alertCtrl.create({
      header: 'Elimina sessione',
      message: `Eliminare la sessione "${session.camp.name}"?`,
      buttons: [
        { text: 'Annulla', role: 'cancel' },
        {
          text: 'Elimina', role: 'destructive',
          handler: async () => {
            try {
              await this.sessionSvc.deleteSession(session.id!);
              this.sessions = this.sessions.filter(s => s.id !== session.id);
              this.tracciamento.evento('sessione_eliminata');
              const t = await this.toast.create({ message: 'Sessione eliminata', duration: 2000, color: 'success' });
              t.present();
            } catch {
              const t = await this.toast.create({ message: 'Errore durante l\'eliminazione', duration: 2000, color: 'danger' });
              t.present();
            }
          }
        }
      ]
    });
    await alert.present();
  }

  async exportPdf(session: ScoutSession) {
    try {
      await this.pdfSvc.generate({
        camp: session.camp,
        createdAt: session.createdAt,
        knotResults: session.knotResults,
        risks: session.risks,
        notes: session.notes
      });
      this.tracciamento.evento('pdf_esportato');
    } catch {
      const t = await this.toast.create({ message: 'Errore durante la generazione del PDF', duration: 3000, color: 'danger' });
      t.present();
    }
  }
}
