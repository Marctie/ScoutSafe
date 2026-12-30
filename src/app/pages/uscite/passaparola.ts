import { UiService } from '../../condivisi/ui.service';
import { Letto } from '../../services/qr.service';
import { TracciamentoService } from '../../services/tracciamento.service';
import { UsciteService } from '../../services/uscite.service';

/** Messaggi presi dal QR di un compagno. */
export async function riceviMessaggi(l: Extract<Letto, { tipo: 'messaggi' }>, uscite: UsciteService, ui: UiService, t: TracciamentoService): Promise<void> {
  if (!uscite.vista(l.gid)) return ui.dici('Questi messaggi sono di un\'uscita di cui non fai parte.', 'warning', 4000);
  const n = uscite.aggiungiDaQr(l.gid, l.messaggi);
  if (n) t.evento('messaggi_qr_letti', { messaggi: n });
  await ui.dici(n === 0 ? 'Li avevi già tutti' : n === 1 ? 'Ricevuto 1 messaggio' : `Ricevuti ${n} messaggi`);
}
