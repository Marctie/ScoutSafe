// Se un file indispensabile non arriva (rete caduta a meta', versione appena pubblicata) l'app resterebbe bianca: qui si riprova.
(function () {
  var CHIAVE = 'scoutsafe_avvii', deciso = false;
  function partita() { return !!document.querySelector('app-root ion-app'); }
  function mostra(testo, tasto) {
    var r = document.querySelector('app-root'); if (!r || partita()) return;
    r.textContent = ''; var d = document.createElement('div'); d.className = 'avvio';
    var p = document.createElement('p'); p.textContent = testo; d.appendChild(p);
    if (tasto) { var b = document.createElement('button'); b.type = 'button'; b.textContent = 'Riprova'; b.onclick = function () { azzera(); location.reload(); }; d.appendChild(b); }
    r.appendChild(d);
  }
  function leggi() { try { return Number(sessionStorage.getItem(CHIAVE)) || 0; } catch (e) { return 9; } }
  function azzera() { try { sessionStorage.removeItem(CHIAVE); } catch (e) { /* niente memoria */ } }
  // Ultimo tentativo: copia salvata difettosa. Si butta solo se il sito risponde davvero; le mappe salvate restano.
  function ripulisci() {
    if (!navigator.serviceWorker || !window.caches) return Promise.resolve();
    return fetch('ngsw.json?ngsw-bypass', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
      .then(function () { return navigator.serviceWorker.getRegistration(); }).then(function (g) { return g && g.unregister(); })
      .then(function () { return caches.keys(); }).then(function (k) { return Promise.all(k.filter(function (n) { return /^ngsw:\/app\/:/.test(n) && n.indexOf(':data:') < 0; }).map(function (n) { return caches.delete(n); })); })
      .catch(function () { /* senza sito si tiene quello che c'e' */ });
  }
  function riprova() {
    if (deciso || partita()) return; deciso = true;
    var n = leggi() + 1;
    if (n > 4) { mostra("ScoutSafe non riesce ad aprirsi. Controlla la rete e riprova tra un minuto.", true); return; }
    try { sessionStorage.setItem(CHIAVE, String(n)); } catch (e) { /* niente memoria */ }
    mostra('Un momento, sto aprendo ScoutSafe…');
    setTimeout(function () { (n === 4 ? ripulisci() : Promise.resolve()).then(function () { location.reload(); }); }, n * 1500);
  }
  addEventListener('error', function (e) { if (e.target && e.target.tagName === 'SCRIPT') riprova(); }, true);
  addEventListener('load', function () { setTimeout(function () { if (partita()) azzera(); else mostra("ScoutSafe ci sta mettendo più del solito.", true); }, 8000); });
})();
