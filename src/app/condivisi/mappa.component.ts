import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, afterNextRender, effect, inject, input, output, signal } from '@angular/core';
import * as L from 'leaflet';

export interface Segno { lat: number; lng: number; testo: string; colore?: string; lettera?: string }

/** Mappa OpenStreetMap. Le zone gia' guardate restano visibili anche senza rete. */
@Component({
  selector: 'app-mappa',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (senzaMappa()) { <p class="mappa-vuota">Mappa di questa zona non salvata: apparirà con la rete. I segni restano giusti.</p> }`,
})
export class MappaComponent implements OnDestroy {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly segni = input<Segno[]>([]);
  readonly zoom = input(13);
  readonly toccabile = input(false);
  readonly tocco = output<{ lat: number; lng: number }>();
  readonly senzaMappa = signal(false);
  private readonly pronta = signal(false);
  private mappa?: L.Map;
  private strato = L.layerGroup();
  private osserva?: ResizeObserver;
  private inquadrata = '';

  constructor() {
    afterNextRender(() => this.avvia());
    effect(() => { if (this.pronta()) this.disegna(this.segni()); });
  }
  private avvia(): void {
    const casa = this.el.nativeElement;
    this.mappa = L.map(casa, { attributionControl: true }).setView([41.9028, 12.4964], this.zoom());
    // crossOrigin: senza, il service worker non puo' conservare le immagini per l'uso senza rete
    const tessere = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, crossOrigin: 'anonymous', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
    tessere.on('tileerror', () => this.senzaMappa.set(true)).on('tileload', () => this.senzaMappa.set(false)).addTo(this.mappa);
    this.strato.addTo(this.mappa);
    this.mappa.on('click', (e: L.LeafletMouseEvent) => { if (this.toccabile()) this.tocco.emit({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.wrap().lng.toFixed(6) }); });
    // Ionic mostra la pagina con un'animazione: la mappa va rimisurata quando prende spazio
    this.osserva = new ResizeObserver(() => { this.mappa?.invalidateSize(); this.inquadra(); });
    this.osserva.observe(casa);
    this.pronta.set(true);
  }
  private disegna(segni: Segno[]): void {
    this.strato.clearLayers();
    for (const s of segni) {
      const icona = document.createElement('span');
      icona.style.background = s.colore ?? '#386641';
      const dritto = icona.appendChild(document.createElement('i'));
      dritto.textContent = s.lettera ?? '⛺';
      const nome = document.createElement('span');
      nome.textContent = s.testo; // mai HTML: i nomi li scrivono gli utenti
      L.marker([s.lat, s.lng], { icon: L.divIcon({ className: 'segno', html: icona, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -32] }), title: s.testo }).bindPopup(nome).addTo(this.strato);
    }
    this.inquadra();
  }
  private inquadra(): void {
    const segni = this.segni(), casa = this.el.nativeElement;
    const chi = segni.map(s => `${s.lat},${s.lng}`).join('|');
    if (!this.mappa || !segni.length || !casa.clientWidth || chi === this.inquadrata) return;
    this.inquadrata = chi;
    if (segni.length === 1) this.mappa.setView([segni[0].lat, segni[0].lng], Math.max(this.mappa.getZoom(), this.zoom()));
    else this.mappa.fitBounds(L.latLngBounds(segni.map(s => [s.lat, s.lng] as [number, number])), { padding: [36, 36], maxZoom: 16 });
  }
  ngOnDestroy(): void { this.osserva?.disconnect(); this.mappa?.remove(); }
}
