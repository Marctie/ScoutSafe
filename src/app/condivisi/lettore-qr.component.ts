import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { IonicModule, ModalController } from '@ionic/angular';
import jsQR from 'jsqr';

/** Fotocamera che legge un QR. Tutto sul telefono: funziona senza rete. Chiude restituendo il testo letto. */
@Component({
  selector: 'app-lettore-qr',
  standalone: true,
  imports: [IonicModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-header><ion-toolbar color="primary"><ion-title>Inquadra il QR</ion-title><ion-buttons slot="end"><ion-button (click)="chiudi()">Chiudi</ion-button></ion-buttons></ion-toolbar></ion-header>
    <ion-content class="lettore">
      <video #video playsinline muted autoplay></video>
      @if (errore()) { <p class="avviso giallo">{{ errore() }}</p> }
      <p class="aiuto">Tieni fermo il telefono a 15-20 cm dallo schermo del compagno.</p>
      <input #file type="file" accept="image/*" hidden (change)="daFoto($event)"/>
      <ion-button expand="block" fill="outline" class="ion-margin" (click)="file.click()"><ion-icon slot="start" name="image-outline"></ion-icon>Usa una foto del QR</ion-button>
    </ion-content>`,
})
export class LettoreQrComponent implements OnInit, OnDestroy {
  private modale = inject(ModalController);
  private video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  readonly errore = signal('');
  private flusso?: MediaStream;
  private vivo = true;
  private tela = document.createElement('canvas');

  async ngOnInit(): Promise<void> {
    try {
      this.flusso = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      if (!this.vivo) return this.spegni();
      const v = this.video().nativeElement;
      v.srcObject = this.flusso;
      await v.play();
      this.cerca();
    } catch {
      this.errore.set('Fotocamera non disponibile o permesso negato. Puoi permetterla dalle impostazioni, oppure usare una foto del QR.');
    }
  }
  private cerca(): void {
    if (!this.vivo) return;
    const v = this.video().nativeElement;
    const testo = v.readyState >= 2 ? this.decifra(v, v.videoWidth, v.videoHeight, 800) : null;
    if (testo) void this.chiudi(testo); else setTimeout(() => this.cerca(), 150);
  }
  private decifra(da: CanvasImageSource, w: number, h: number, max: number): string | null {
    const k = Math.min(1, max / Math.max(w, h));
    this.tela.width = Math.round(w * k);
    this.tela.height = Math.round(h * k);
    const c = this.tela.getContext('2d', { willReadFrequently: true });
    if (!c || !this.tela.width || !this.tela.height) return null;
    c.drawImage(da, 0, 0, this.tela.width, this.tela.height);
    return jsQR(c.getImageData(0, 0, this.tela.width, this.tela.height).data, this.tela.width, this.tela.height)?.data || null;
  }
  async daFoto(e: Event): Promise<void> {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const testo = this.decifra(img, img.naturalWidth, img.naturalHeight, 1400);
      if (testo) return void this.chiudi(testo);
    } catch { /* sotto */ } finally { URL.revokeObjectURL(url); }
    this.errore.set('In questa foto non trovo un QR leggibile.');
  }
  chiudi(testo?: string): Promise<boolean> { return this.modale.dismiss(testo ?? null); }
  private spegni(): void { this.flusso?.getTracks().forEach(t => t.stop()); }
  ngOnDestroy(): void { this.vivo = false; this.spegni(); }
}
