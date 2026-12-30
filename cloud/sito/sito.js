// Sceglie le istruzioni giuste per il dispositivo e offre l'installazione con un tocco dove il browser la permette.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const schede = [...document.querySelectorAll('[role=tab]')];
function mostra(t) {
  for (const s of schede) {
    const si = s === t;
    s.setAttribute('aria-selected', si);
    s.tabIndex = si ? 0 : -1;
    document.getElementById(s.getAttribute('aria-controls')).hidden = !si;
  }
}
schede.forEach((s, i) => {
  s.addEventListener('click', () => mostra(s));
  s.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d) { const n = schede[(i + d + schede.length) % schede.length]; mostra(n); n.focus(); }
  });
});
mostra(document.getElementById(ios ? 't-ios' : /Android/.test(navigator.userAgent) ? 't-android' : 't-pc'));

const tasto = document.getElementById('installa-ora');
let richiesta;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); richiesta = e; tasto.hidden = false; document.getElementById('apri').className = 'tasto bordo'; });
tasto.addEventListener('click', async () => { if (!richiesta) return; richiesta.prompt(); await richiesta.userChoice; richiesta = null; tasto.hidden = true; });
