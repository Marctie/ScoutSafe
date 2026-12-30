import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { leggi, nuovoId, scrivi } from './memoria';

interface RichiestaInstallazione extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
export type Piattaforma = 'android' | 'ios-app' | 'ios-safari' | 'web';

/** Che telefono e', se l'app e' installata e come installarla. */
@Injectable({ providedIn: 'root' })
export class DispositivoService {
  readonly nativa = Capacitor.isNativePlatform();
  readonly ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  readonly android = /Android/.test(navigator.userAgent);
  readonly installata = this.nativa || matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  readonly piattaforma: Piattaforma = this.ios ? (this.installata ? 'ios-app' : 'ios-safari') : this.android ? 'android' : 'web';
  readonly id = this.creaId();
  /** Vero quando il browser permette di installare con un tocco (Android e computer). */
  readonly installabile = signal(false);
  private richiesta: RichiestaInstallazione | null = null;

  constructor() {
    addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      this.richiesta = e as RichiestaInstallazione;
      this.installabile.set(true);
    });
    addEventListener('appinstalled', () => this.installabile.set(false));
    // chiede al browser di non cancellare i dati quando lo spazio scarseggia
    navigator.storage?.persist?.().catch(() => false);
  }
  async installa(): Promise<boolean> {
    if (!this.richiesta) return false;
    await this.richiesta.prompt();
    const { outcome } = await this.richiesta.userChoice;
    this.richiesta = null;
    this.installabile.set(false);
    return outcome === 'accepted';
  }
  private creaId(): string {
    const id = leggi<string | null>('scoutsafe_dispositivo', null) ?? nuovoId();
    scrivi('scoutsafe_dispositivo', id);
    return id;
  }
}
