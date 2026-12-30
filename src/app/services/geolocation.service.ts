import { Injectable } from '@angular/core';
import { Geolocation } from '@capacitor/geolocation';

export interface GeoPosition {
  lat: number;
  lng: number;
  accuracy?: number;
}

@Injectable({ providedIn: 'root' })
export class GeolocationService {

  /** Vero se il permesso di localizzazione (fine o approssimata) e' concesso. */
  async hasPermission(): Promise<boolean> {
    try {
      const status = await Geolocation.checkPermissions();
      return status.location === 'granted' || status.coarseLocation === 'granted';
    } catch {
      // Piattaforma/browser senza Permissions API (es. alcuni browser desktop): non blocchiamo l'uso,
      // il prompt nativo del browser scattera' comunque al primo getCurrentPosition().
      return true;
    }
  }

  /** Controlla i permessi e, se non concessi, li richiede subito. Ritorna true se concessi al termine. */
  async ensurePermission(): Promise<boolean> {
    try {
      const status = await Geolocation.checkPermissions();
      if (status.location === 'granted' || status.coarseLocation === 'granted') return true;
      const requested = await Geolocation.requestPermissions();
      return requested.location === 'granted' || requested.coarseLocation === 'granted';
    } catch {
      return true;
    }
  }

  async getCurrentPosition(): Promise<GeoPosition> {
    // senza rete il GPS da freddo e' lento: prima si prova preciso, poi ci si accontenta di una posizione recente
    try {
      return this.converti(await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 15_000, maximumAge: 10_000 }));
    } catch (e) {
      if (this.negato(e)) throw new Error('Permesso posizione negato: attivalo dalle impostazioni del telefono, alla voce ScoutSafe o del browser.');
    }
    try {
      return this.converti(await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 }));
    } catch {
      throw new Error('Posizione non trovata. Attiva il GPS, spostati all\'aperto e riprova.');
    }
  }
  private converti(p: { coords: { latitude: number; longitude: number; accuracy: number } }): GeoPosition { return { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }; }
  private negato(e: unknown): boolean { return (e as { code?: unknown })?.code === 1 || /denied/i.test(String((e as Error)?.message)); }
}
