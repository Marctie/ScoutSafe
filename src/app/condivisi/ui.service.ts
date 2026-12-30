import { Injectable, inject } from '@angular/core';
import { AlertController, LoadingController, ToastController } from '@ionic/angular';
import { ErroreRete, ErroreServizio } from '../services/api.service';
import { TracciamentoService } from '../services/tracciamento.service';
import { AzioneRifiutata } from '../uscite/logica';

/** Messaggi brevi, conferme e attese: uguali in tutta l'app. */
@Injectable({ providedIn: 'root' })
export class UiService {
  private toastCtrl = inject(ToastController);
  private alertCtrl = inject(AlertController);
  private loadingCtrl = inject(LoadingController);
  private tracciamento = inject(TracciamentoService);

  async dici(message: string, color: 'success' | 'warning' | 'danger' | 'medium' = 'success', duration = 2500): Promise<void> {
    await (await this.toastCtrl.create({ message, color, duration, position: 'top', buttons: duration > 4000 ? [{ text: 'OK', role: 'cancel' }] : [] })).present();
  }
  /** Mostra l'errore; se e' imprevisto lo registra anche. */
  async errore(e: unknown): Promise<void> {
    const previsto = e instanceof ErroreRete || e instanceof ErroreServizio || e instanceof AzioneRifiutata;
    if (!previsto) this.tracciamento.errore(e);
    await this.dici(e instanceof Error && e.message ? e.message : 'Qualcosa non ha funzionato. Riprova.', e instanceof ErroreRete ? 'warning' : 'danger', 4000);
  }
  async conferma(header: string, message: string, si: string, pericolo = false): Promise<boolean> {
    const a = await this.alertCtrl.create({ header, message, buttons: [{ text: 'Annulla', role: 'cancel' }, { text: si, role: pericolo ? 'destructive' : 'ok' }] });
    await a.present();
    return ['ok', 'destructive'].includes((await a.onDidDismiss()).role ?? '');
  }
  async chiedi(header: string, message: string, campi: { name: string; placeholder: string; type?: 'text' | 'password'; max?: number }[], si = 'Conferma'): Promise<Record<string, string> | null> {
    const a = await this.alertCtrl.create({
      header, message, inputs: campi.map(c => ({ name: c.name, placeholder: c.placeholder, type: c.type ?? 'text', attributes: { maxlength: c.max ?? 200, autocomplete: 'off' } })),
      buttons: [{ text: 'Annulla', role: 'cancel' }, { text: si, role: 'ok' }],
    });
    await a.present();
    const r = await a.onDidDismiss();
    return r.role === 'ok' ? (r.data?.values ?? {}) : null;
  }
  async attendi<T>(message: string, f: () => Promise<T>): Promise<T> {
    const l = await this.loadingCtrl.create({ message });
    await l.present();
    try { return await f(); } finally { await l.dismiss(); }
  }
}
