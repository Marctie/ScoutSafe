import { RiskAssessment, RiskItem, RiskLevel } from '../../../services/environmental-risk.service';

export const LIVELLI: Record<RiskLevel, string> = { sconosciuto: 'Non valutato', nessuno: 'Nessuno', basso: 'Basso', medio: 'Medio', alto: 'ALTO' };
export const voci = (r: RiskAssessment | null | undefined): RiskItem[] => (r ? [r.flood, r.wind, r.temperature, r.snow, r.seismic] : []);
export function peggiore(r: RiskAssessment): RiskLevel {
  const scala: RiskLevel[] = ['alto', 'medio', 'basso', 'nessuno'];
  return scala.find(l => voci(r).some(v => v.level === l)) ?? 'sconosciuto';
}
export const colore = (l: RiskLevel): string => ({ sconosciuto: 'dark', nessuno: 'medium', basso: 'success', medio: 'warning', alto: 'danger' })[l];
