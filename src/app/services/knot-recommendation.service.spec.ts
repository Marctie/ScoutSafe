import { KnotQuery, UseCase } from '../models/knot.model';
import { KnotRecommendationService } from './knot-recommendation.service';

const base: KnotQuery = { useCase: 'anchor', ropeCondition: 'dry', ropeType: 'synthetic', loadType: 'static', experience: 'beginner', purpose: 'tent', windIntensity: 'none' };

describe('KnotRecommendationService', () => {
  const s = new KnotRecommendationService();
  const nodi = (q: Partial<KnotQuery>) => s.getRecommendations({ ...base, ...q });
  const USI: UseCase[] = ['anchor', 'join', 'loop', 'hitch', 'binding', 'climbing'];

  it('propone fino a tre nodi, dal piu\' adatto, con il motivo in italiano', () => {
    for (const useCase of USI) {
      const r = nodi({ useCase });
      expect(r.length).withContext(useCase).toBeGreaterThan(0);
      expect(r.length).toBeLessThanOrEqual(3);
      expect(r.map(x => x.score)).toEqual(r.map(x => x.score).sort((a, b) => b - a));
      expect(r[0].knot.category).withContext(useCase).toContain(useCase);
      expect(r.every(x => x.reason.length > 0 && !/suitable|works/i.test(x.reason))).toBeTrue();
    }
  });
  it('con la corda bagnata non propone nodi che bagnati si sciolgono', () => {
    for (const useCase of USI) for (const purpose of ['tent', 'rescue', 'climbing', 'general', 'tool'] as const) {
      expect(nodi({ useCase, purpose, ropeCondition: 'wet' }).filter(x => !x.knot.worksWet).map(x => x.knot.id)).withContext(`${useCase} ${purpose}`).toEqual([]);
    }
  });
  it('per ogni combinazione resta almeno un nodo', () => {
    for (const useCase of USI) for (const loadType of ['static', 'dynamic', 'heavy'] as const) for (const ropeCondition of ['dry', 'wet'] as const) for (const experience of ['beginner', 'expert'] as const) {
      expect(nodi({ useCase, loadType, ropeCondition, experience }).length).withContext(`${useCase} ${loadType} ${ropeCondition}`).toBeGreaterThan(0);
    }
  });
  it('non propone mai nodi che non reggono quel carico', () => {
    for (const purpose of ['climbing', 'rescue', 'tent', 'bridge'] as const) for (const loadType of ['dynamic', 'heavy'] as const) for (const useCase of USI) {
      expect(nodi({ useCase, purpose, loadType, experience: 'expert' }).filter(x => !x.knot.loadTypes.includes(loadType)).map(x => x.knot.id)).withContext(`${useCase} ${purpose} ${loadType}`).toEqual([]);
    }
  });
});
