import { Injectable, inject } from '@angular/core';
import { CampDetails } from '../models/camp.model';
import { KnotQuery, KnotResult } from '../models/knot.model';
import { RiskAssessment } from './environmental-risk.service';
import { ApiService } from './api.service';
import { leggi, scrivi } from './memoria';

interface Lavoro { campo: CampDetails | null; nodi: KnotResult[]; domanda: KnotQuery | null; rischi: RiskAssessment | null }
const CHIAVE = 'scoutsafe_campo';

/** Campo, nodi e rischi su cui si sta lavorando: restano anche chiudendo l'app, separati per persona. */
@Injectable({ providedIn: 'root' })
export class CampoService {
  private api = inject(ApiService);
  private di: string | null = this.api.uid;
  private lavoro = this.carica();
  private stato(): Lavoro {
    if (this.di !== this.api.uid) { this.di = this.api.uid; this.lavoro = this.carica(); } // e' entrata un'altra persona
    return this.lavoro;
  }
  get campo() { return this.stato().campo; }
  get nodi() { return this.stato().nodi; }
  get domanda() { return this.stato().domanda; }
  get rischi() { return this.stato().rischi; }

  /** Spostando il campo l'analisi dei rischi precedente non vale piu'. */
  salvaCampo(campo: CampDetails): void {
    const p = this.campo;
    const spostato = !p || Math.abs(p.lat - campo.lat) > 0.01 || Math.abs(p.lng - campo.lng) > 0.01;
    this.cambia({ campo, ...(spostato ? { rischi: null } : {}) });
  }
  salvaNodi(nodi: KnotResult[], domanda: KnotQuery): void { this.cambia({ nodi, domanda }); }
  salvaRischi(rischi: RiskAssessment): void { this.cambia({ rischi }); }

  private cambia(x: Partial<Lavoro>): void {
    this.lavoro = { ...this.stato(), ...x };
    scrivi(`${CHIAVE}_${this.di}`, this.lavoro);
  }
  private carica(): Lavoro {
    const l = { campo: null, nodi: [], domanda: null, rischi: null, ...leggi<Partial<Lavoro>>(`${CHIAVE}_${this.api.uid}`, {}) } as Lavoro;
    return l.rischi ? { ...l, rischi: { ...l.rischi, updatedAt: new Date(l.rischi.updatedAt) } } : l;
  }
}
