import { Messaggio, Uscita } from '../uscite/logica';
import { QrService } from './qr.service';

const uscita: Uscita = { nome: 'Perché no? 🏕️', tipo: 'campo', destinazione: { nome: 'Rifugio', lat: 41.93, lng: 13.15 }, ritrovo: 1_800_000_000_000, rientro: 1_800_100_000_000, luogoRitrovo: 'Sede', emergenza: { nome: 'Casa', telefono: '+39061234' }, note: 'segreta' };
const msg = (i: number, testo = `messaggio ${i} àèì 🌧️`): Messaggio => ({ id: `messaggio-${i}`, uid: `utente-${i % 3}`, nome: 'Anna', testo, alle: 1_700_000_000_000 + i });

describe('QrService', () => {
  const qr = new QrService(), GID = 'gruppo-12345';

  it('invito: andata e ritorno, note escluse', async () => {
    const l = await qr.leggi(await qr.invito(GID, 'ABCD2345', uscita));
    expect(l).toEqual({ tipo: 'invito', codice: 'ABCD2345', dati: { gid: GID, codice: 'ABCD2345', uscita: { ...uscita, note: '' } } });
  });
  it('invito senza punto sulla mappa', async () => {
    const l = await qr.leggi(await qr.invito(GID, 'ABCD2345', { ...uscita, destinazione: { nome: 'Boh' } }));
    expect(l.tipo === 'invito' && l.dati?.uscita.destinazione).toEqual({ nome: 'Boh' });
  });
  it('invito con il programma rovinato: resta il codice', async () => {
    expect(await qr.leggi(qr.link('abcd-2345') + '?d=Crotto')).toEqual({ tipo: 'invito', codice: 'ABCD2345', dati: null });
    await expectAsync(qr.leggi(qr.link('ABCD0000'))).toBeRejected();
  });
  it('messaggi: andata e ritorno degli ultimi che entrano', async () => {
    const tutti = Array.from({ length: 40 }, (_, i) => msg(i));
    const { testo, quanti } = await qr.messaggi(GID, tutti);
    expect(testo.length).toBeLessThanOrEqual(1100);
    expect(await qr.leggi(testo)).toEqual({ tipo: 'messaggi', gid: GID, messaggi: tutti.slice(-quanti) });
    await expectAsync(qr.messaggi(GID, [])).toBeRejected();
  });
  it('un solo messaggio lunghissimo si passa comunque', async () => {
    const lungo = msg(1, Array.from(crypto.getRandomValues(new Uint8Array(1000)), x => String.fromCharCode(0x21 + x % 94)).join(''));
    const { testo } = await qr.messaggi(GID, [msg(0), lungo]);
    const l = await qr.leggi(testo);
    expect(l.tipo === 'messaggi' && l.messaggi).toEqual([lungo]);
    expect(await qr.immagine(testo)).toMatch(/^data:image\/png/);
  });
  it('un messaggio che non entra in nessun QR: lo dice in italiano', async () => {
    const strano = msg(2, Array.from(crypto.getRandomValues(new Uint16Array(1000)), x => String.fromCharCode(0x4e00 + x % 20000)).join(''));
    await expectAsync(qr.messaggi(GID, [strano])).toBeRejectedWithError(/troppo lungo/);
  });
  it('rifiuta QR estranei o rovinati e scarta righe non valide', async () => {
    for (const t of ['https://example.com', '', 'SCOUTSAFE:', 'SCOUTSAFE:Cxxxx', 'SCOUTSAFE:N!!!']) await expectAsync(qr.leggi(t)).withContext(t).toBeRejected();
    const finto = 'SCOUTSAFE:N' + btoa(JSON.stringify([GID, ['x', 'u', 'n', 't', 1], ['messaggio-9', 'u', 'n', 't', 1], ['messaggio-8', 'u', 'n', 5, 1]])).replace(/=+$/, '');
    const l = await qr.leggi(finto);
    expect(l.tipo === 'messaggi' && l.messaggi.map(m => m.id)).toEqual(['messaggio-9']);
  });
});
