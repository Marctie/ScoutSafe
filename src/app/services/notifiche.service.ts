import { Injectable, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, timeout } from 'rxjs';
import { ApiService } from './api.service';
import { DispositivoService } from './dispositivo.service';
import { TracciamentoService } from './tracciamento.service';

export type StatoNotifiche = 'attive' | 'spente' | 'negate' | 'da_installare' | 'non_supportate';

@Injectable({ providedIn: 'root' })
export class NotificheService {
  private push = inject(SwPush);
  private api = inject(ApiService);
  private dispositivo = inject(DispositivoService);
  private tracciamento = inject(TracciamentoService);
  readonly stato = signal<StatoNotifiche>(this.iniziale());

  private iniziale(): StatoNotifiche {
    if (this.dispositivo.ios && !this.dispositivo.installata) return 'da_installare'; // Apple le permette solo all'app sulla schermata Home
    if (!this.push.isEnabled || !('Notification' in window) || !('PushManager' in window)) return 'non_supportate';
    return Notification.permission === 'denied' ? 'negate' : 'spente';
  }
  private async iscrizione(): Promise<PushSubscription | null> {
    if (!this.push.isEnabled) return null;
    return firstValueFrom(this.push.subscription.pipe(timeout(4000))).catch(() => null);
  }
  /** All'avvio: l'indirizzo di notifica puo' cambiare da solo, quindi si rimanda al server. */
  async controlla(): Promise<void> {
    this.stato.set(this.iniziale());
    if (this.stato() !== 'spente' || Notification.permission !== 'granted') return;
    const s = await this.iscrizione();
    if (!s) return;
    this.stato.set('attive');
    if (this.api.token) await this.api.chiedi('POST', '/push', s.toJSON()).catch(() => undefined);
  }
  /** Va chiamata da un tocco: iPhone altrimenti non mostra la richiesta. */
  async attiva(): Promise<void> {
    const p = await Notification.requestPermission();
    this.tracciamento.evento('notifiche_permesso', { esito: p === 'granted' ? 'concesso' : 'negato' });
    if (p !== 'granted') {
      this.stato.set(p === 'denied' ? 'negate' : 'spente');
      throw new Error('Permesso non concesso: puoi cambiarlo dalle impostazioni del telefono.');
    }
    const { chiave } = await this.api.chiedi<{ chiave: string }>('GET', '/push');
    const s = await this.push.requestSubscription({ serverPublicKey: chiave });
    await this.api.chiedi('POST', '/push', s.toJSON());
    this.stato.set('attive');
  }
  async disattiva(): Promise<void> {
    const s = await this.iscrizione();
    if (s) {
      await this.api.chiedi('DELETE', '/push', { endpoint: s.endpoint }).catch(() => undefined);
      await s.unsubscribe().catch(() => false);
    }
    this.stato.set('spente');
  }
  /** All'uscita dall'account l'indirizzo si spegne sempre, anche senza rete: chi usera' il telefono dopo non deve leggere i messaggi altrui. */
  async scollega(): Promise<string | null> {
    const s = await this.iscrizione();
    await s?.unsubscribe().catch(() => false);
    this.stato.set(this.iniziale());
    return s?.endpoint ?? null;
  }
  async prova(): Promise<void> { await this.api.chiedi('POST', '/push/prova', {}); }
}
