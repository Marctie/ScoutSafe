import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { DatiNonDisponibili, EnvironmentalRiskService, RiskAssessment } from './environmental-risk.service';

const calmo = { precipitation_sum: [0, 1], windspeed_10m_max: [5, 8], snowfall_sum: [0, 0], temperature_2m_max: [22, 24], temperature_2m_min: [12, 14] };

describe('EnvironmentalRiskService', () => {
  let http: HttpTestingController;
  const valuta = (meteo: object | null, sismi: object | null): Promise<RiskAssessment> => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const p = TestBed.inject(EnvironmentalRiskService).assess(41.93, 13.15);
    const rispondi = (parte: string, x: object | null) => { const r = http.expectOne(q => q.url.includes(parte)); if (x) r.flush(x); else r.error(new ProgressEvent('error')); };
    rispondi('open-meteo', meteo); rispondi('usgs', sismi); rispondi('nominatim', { address: {} });
    return p;
  };
  const livelli = (r: RiskAssessment) => [r.flood, r.wind, r.temperature, r.snow].map(x => x.level);

  it('rete assente: errore, mai "nessun rischio"', async () => { await expectAsync(valuta(null, null)).toBeRejectedWithError(DatiNonDisponibili); });
  it('meteo assente: non valutato', async () => {
    const r = await valuta(null, { features: [] });
    expect(new Set(livelli(r))).toEqual(new Set(['sconosciuto']));
    expect(r.seismic.level).toBe('nessuno');
  });
  it('risposte vuote o incomplete: non valutato', async () => {
    const vuoti = [{}, { daily: {} }, { daily: { ...calmo, precipitation_sum: [] } }, { daily: { ...calmo, windspeed_10m_max: [null, null] } }, { daily: { ...calmo, temperature_2m_min: undefined } }];
    for (const v of vuoti) { TestBed.resetTestingModule(); const r = await valuta(v, { features: [] }); expect(new Set(livelli(r))).withContext(JSON.stringify(v)).toEqual(new Set(['sconosciuto'])); }
  });
  it('sismi senza elenco: non valutato', async () => { expect((await valuta({ daily: calmo }, {})).seismic.level).toBe('sconosciuto'); });
  it('tempo buono e tempo pericoloso', async () => {
    expect(livelli(await valuta({ daily: calmo }, { features: [] }))).not.toContain('alto');
    TestBed.resetTestingModule();
    const r = await valuta({ daily: { ...calmo, precipitation_sum: [null, 90], windspeed_10m_max: [100], snowfall_sum: [60], temperature_2m_min: [-15] } }, { features: [{ properties: { mag: 5.4 } }] });
    expect([...livelli(r), r.seismic.level]).toEqual(['alto', 'alto', 'alto', 'alto', 'alto']);
  });
});
