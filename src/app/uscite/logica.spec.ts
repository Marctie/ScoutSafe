import { applica, Azione, AzioneRifiutata, codiceValido, distanza, entra, Gruppo, LIMITI, normalizzaCodice, nuovoCodice, nuovoGruppo, punto, rotta, Uscita, validaUscita } from './logica';

const T = 1_800_000_000_000;
const uscita = (x: Partial<Uscita> = {}): Uscita => ({ nome: 'Hike', tipo: 'hike', destinazione: { nome: 'Rifugio' }, ritrovo: T, luogoRitrovo: 'Sede', rientro: T + 86_400_000, emergenza: { nome: 'Casa', telefono: '+39 06 123' }, note: '', ...x });
type Bozza = Azione extends infer A ? (A extends Azione ? Omit<A, 'id' | 'at'> & Partial<Pick<Azione, 'id' | 'at'>> : never) : never;
let n = 0;
const az = (a: Bozza): Azione => ({ id: `azione-${++n}`, at: T + n, ...a }) as Azione;

describe('regole delle uscite', () => {
  let g: Gruppo;
  beforeEach(() => { g = nuovoGruppo('gruppo-1', 'ABCD2345', uscita(), { uid: 'capo', nome: 'Anna' }, T); entra(g, { uid: 'bea', nome: 'Bea' }, T); entra(g, { uid: 'ciro', nome: 'Ciro' }, T); });

  it('controlla e ripulisce i dati dell\'uscita', () => {
    expect(validaUscita(uscita({ nome: '  Hike\u0007 ' })).nome).toBe('Hike');
    expect(validaUscita(uscita()).emergenza.telefono).toBe('+3906123');
    expect(validaUscita(uscita({ tipo: 'toString' as never })).tipo).toBe('altro');
    for (const x of [{ nome: ' ' }, { rientro: T }, { rientro: T + 61 * 86_400_000 }, { ritrovo: NaN }, { destinazione: { nome: 'X', lat: 91, lng: 0 } }, { destinazione: { nome: 'X', lat: 10 } }, { note: 'x'.repeat(2001) }]) expect(() => validaUscita(uscita(x))).toThrowError(AzioneRifiutata);
  });
  it('chi non partecipa non puo\' fare nulla', () => expect(() => applica(g, az({ tipo: 'messaggio', testo: 'ciao' }), 'estraneo')).toThrowError(AzioneRifiutata));
  it('le azioni dei capi sono vietate agli altri', () => {
    const riservate: Bozza[] = [{ tipo: 'modifica', uscita: uscita() }, { tipo: 'appello' }, { tipo: 'materiale_togli', voce: 'base-0' }, { tipo: 'rientrati' }, { tipo: 'promuovi', uid: 'bea' }, { tipo: 'rimuovi', uid: 'ciro' }];
    const prima = JSON.stringify(g);
    for (const a of riservate) expect(() => applica(g, az(a), 'bea')).withContext(a.tipo).toThrowError(AzioneRifiutata);
    expect(JSON.stringify(g)).toBe(prima);
    for (const a of riservate) expect(applica(g, az(a), 'capo')).withContext(a.tipo).not.toBeNull();
  });
  it('ripetere la stessa azione non cambia nulla', () => {
    const app = az({ tipo: 'appello' }), sos = az({ tipo: 'sos', testo: 'aiuto', lat: 41, lng: 13 });
    const tutte: [Azione, string][] = [[az({ tipo: 'messaggio', testo: 'ciao' }), 'bea'], [az({ tipo: 'posizione', lat: 41, lng: 13, precisione: 9 }), 'bea'], [app, 'capo'], [az({ tipo: 'presente', appello: app.id }), 'bea'], [sos, 'bea'], [az({ tipo: 'sos_chiuso', sos: sos.id }), 'capo'],
      [az({ tipo: 'materiale_aggiungi', testo: 'Mazza' }), 'bea'], [az({ tipo: 'materiale_prendo', voce: 'base-1', prendo: true }), 'bea'], [az({ tipo: 'materiale_togli', voce: 'base-0' }), 'capo'], [az({ tipo: 'rientrati' }), 'capo'], [az({ tipo: 'promuovi', uid: 'bea' }), 'capo'], [az({ tipo: 'rimuovi', uid: 'ciro' }), 'capo']];
    for (const [a, chi] of tutte) {
      expect(applica(g, a, chi)).withContext(a.tipo).not.toBeNull();
      const dopo = JSON.stringify(g);
      expect(applica(g, a, chi)).withContext(a.tipo + ' ripetuta').toBeNull();
      expect(JSON.stringify(g)).withContext(a.tipo).toBe(dopo);
    }
  });
  it('i messaggi arrivati in ritardo vanno al loro posto e restano gli ultimi 300', () => {
    applica(g, az({ tipo: 'messaggio', testo: 'dopo', at: T + 50_000 }), 'bea');
    applica(g, az({ tipo: 'messaggio', testo: 'prima', at: T + 10_000 }), 'ciro');
    expect(g.messaggi.map(m => m.testo)).toEqual(['prima', 'dopo']);
    for (let i = 0; i < 310; i++) applica(g, az({ tipo: 'messaggio', testo: `m${i}`, at: T + 60_000 + i }), 'bea');
    expect(g.messaggi.length).toBe(LIMITI.messaggi);
    expect(g.messaggi[299].testo).toBe('m309');
    expect(() => applica(g, az({ tipo: 'messaggio', testo: '  ' }), 'bea')).toThrowError(AzioneRifiutata);
  });
  it('una posizione vecchia non copre quella nuova e a fine uscita spariscono tutte', () => {
    applica(g, az({ tipo: 'posizione', lat: 41, lng: 13, precisione: 5, at: T + 9000 }), 'bea');
    expect(applica(g, az({ tipo: 'posizione', lat: 40, lng: 12, precisione: 5, at: T + 8000 }), 'bea')).toBeNull();
    expect(g.posizioni['bea'].lat).toBe(41);
    applica(g, az({ tipo: 'rientrati' }), 'capo');
    expect(g.posizioni).toEqual({});
  });
  it('un SOS vale anche senza posizione e lo chiude solo chi l\'ha lanciato o un capo', () => {
    const s = az({ tipo: 'sos', testo: '' });
    applica(g, s, 'bea');
    expect(g.sos[0].lat).toBeUndefined();
    expect(() => applica(g, az({ tipo: 'sos_chiuso', sos: s.id }), 'ciro')).toThrowError(AzioneRifiutata);
    expect(applica(g, az({ tipo: 'sos_chiuso', sos: s.id }), 'bea')).not.toBeNull();
  });
  it('il materiale gia\' preso non si ruba', () => {
    applica(g, az({ tipo: 'materiale_prendo', voce: 'base-1', prendo: true }), 'bea');
    expect(() => applica(g, az({ tipo: 'materiale_prendo', voce: 'base-1', prendo: true }), 'ciro')).toThrowError(AzioneRifiutata);
  });
  it('il gruppo non resta senza capo e chi esce libera il suo materiale', () => {
    applica(g, az({ tipo: 'materiale_prendo', voce: 'base-1', prendo: true }), 'capo');
    applica(g, az({ tipo: 'esci' }), 'capo');
    expect(g.membri.map(m => [m.uid, m.ruolo])).toEqual([['bea', 'capo'], ['ciro', 'membro']]);
    expect(g.materiale[1].chi).toBeNull();
  });
  it('si entra una volta sola e fino al limite', () => {
    expect(entra(g, { uid: 'bea', nome: 'Bea' }, T)).toBeFalse();
    while (g.membri.length < LIMITI.membri) entra(g, { uid: `u${g.membri.length}`, nome: 'X' }, T);
    expect(() => entra(g, { uid: 'troppi', nome: 'X' }, T)).toThrowError(AzioneRifiutata);
  });
  it('codici invito', () => {
    const c = Array.from({ length: 200 }, nuovoCodice);
    expect(c.every(codiceValido)).toBeTrue();
    expect(new Set(c).size).toBe(200);
    expect(normalizzaCodice(' abcd-2345 ')).toBe('ABCD2345');
    for (const x of ['ABCD234', 'ABCD2340', 'ABCDI345', '']) expect(codiceValido(x)).withContext(x).toBeFalse();
  });
  it('distanza e direzione', () => {
    const roma = { lat: 41.9028, lng: 12.4964 }, milano = { lat: 45.4642, lng: 9.19 };
    const r = rotta(roma, milano);
    expect(r.metri / 1000).toBeCloseTo(477, -1);
    expect(punto(r.gradi)).toBe('nord-ovest');
    expect(rotta(roma, roma).metri).toBe(0);
    expect([punto(0), punto(90), punto(181), punto(359)]).toEqual(['nord', 'est', 'sud', 'nord']);
    expect([distanza(999.4), distanza(1540), distanza(25_400)]).toEqual(['999 m', '1,5 km', '25 km']);
  });
});
