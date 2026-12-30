# Chatlog

## 30 dicembre 2026 · Versione 2.0.0

**Pubblicata il 30/12/2026** su https://scoutsafe.marcopeluso99.workers.dev (app: `/app/`).

### Richiesta

Giro completo di prove e miglioramenti; registrazione vera per chi usa l'app; azioni tracciate per utente nel bot Telegram su Cloudflare; gruppi per le uscite con destinazione; notifiche su Android e iPhone; funzionamento senza rete; pagina di presentazione con guida all'installazione; tutto su Cloudflare; manuale breve. Messaggi via Bluetooth solo se possibile.

### Decisioni

| Decisione | Perché |
|---|---|
| Account, uscite, chat e notifiche su Cloudflare, senza Supabase | Scelta lasciata a Claude. Un solo servizio, collegamento interno con il bot, nessuna chiave da distribuire |
| Regole delle uscite in un solo file per app e server | Il telefono applica subito l'azione senza rete e il server arriva allo stesso risultato |
| Codice di recupero al posto dell'email | Manca un dominio da cui spedire |
| QR al posto del Bluetooth | Il Bluetooth tra due telefoni non è possibile in una web app, e su iPhone manca del tutto |
| Al bot arrivano solo azione e utente | Testi, luoghi e nomi possono riguardare minori |
| Lavoro diviso con la sessione del Bot Control Center | Là il bot `scout`, qui app e server |

### Come si è lavorato

Su richiesta il lavoro finale è stato diviso tra più agenti: documenti e stima dei consumi, revisione di sicurezza, prove unitarie e revisione dell'app. Le correzioni sono state riportate in un'unica copia e riprovate insieme.

### Che cosa è cambiato

- **Nuovo:** account, uscite di gruppo (piano, chat, appello, posizioni, zaino, SOS, promemoria, mancato rientro), inviti con link, codice e QR, messaggi con il QR, notifiche push, coda delle azioni senza rete, guida all'installazione, pagina di presentazione, informativa, tracciamento.
- **Rifatto:** accesso, schede Campo, Rischi, Nodi, Rapporto, Storico e Profilo, manuale, README.
- **Tolto:** Firebase, vecchia pagina iniziale, credenziali scritte nel codice.
- **Script:** `cloud/scripts/monta.mjs` e `cloud/scripts/pubblica.mjs`.

### Difetti trovati e corretti

Già presenti nella versione 1:

1. Senza dati la pagina Rischi mostrava «Nessuno», cioè nessun rischio. Ora «Non valutato», anche se la risposta arriva vuota.
2. I colori dei livelli di rischio non comparivano.
3. Campo, nodi e rischi si perdevano ricaricando.
4. Manifest e icone mancavano dalla compilazione: l'app non si installava davvero.
5. Le mappe viste non restavano senza rete e i segnaposto dipendevano da un sito esterno.
6. Lo storico non si aggiornava rientrando nella pagina e il rapporto restava «Salvato» anche dopo una modifica.
7. Registrazione spenta e credenziali di prova scritte nel codice: tolte.
8. Motivi dei nodi in inglese.
9. Previsioni vecchie mostrate come aggiornate adesso.

Emersi durante le prove di questa versione:

10. **Messaggio in diretta che spariva.** Una risposta del server più vecchia, arrivata dopo, copriva lo stato più nuovo. Ora ogni modifica aumenta `rev` e l'app scarta le risposte superate.
11. Un'analisi arrivata a metà sostituiva quella completa già salvata: ora resta quella completa, con la sua data.
12. Senza rete l'analisi dei rischi aspettava oltre 12 secondi: ora lo dice subito.
13. Eventi doppi contati come nuovi dal server.
14. Testo del consenso tagliato nella registrazione e descrizioni dei rischi troppo strette.

Emersi dalla revisione, **SOS e sicurezza delle persone**:

15. Con più uscite in coda un SOS poteva perdersi, o restare bloccato da un invito ancora in attesa. Ora passa davanti a tutto ciò che può partire.
16. Se il servizio notifiche non rispondeva, l'SOS arrivava al gruppo senza notifica. Ora l'avviso si conserva e si ritenta.
17. Le notifiche di SOS diversi si coprivano a vicenda.
18. Nodi consigliati anche se inadatti alla corda bagnata o al carico scelto.
19. La pagina Rischi poteva restare ferma su «Analisi in corso».

**Accessi e riservatezza**:

20. Eventi falsificabili da fuori e quote gratuite esauribili da estranei. Ora i nomi ammessi sono un elenco chiuso, con tetti giornalieri.
21. Chi veniva tolto da un'uscita poteva rientrare con lo stesso codice: ora il codice cambia.
22. Il cambio password non chiudeva notifiche e chat sugli altri dispositivi.
23. L'uscita dall'account poteva lasciare accese le notifiche: ora si spengono sempre, anche senza rete.
24. Su un telefono condiviso, dati del campo e posizione automatica passavano da una persona all'altra: ora sono separati.
25. Posizioni arrivate dopo il rientro venivano conservate.
26. Limiti sui tentativi aggirabili con IPv6, e chi sbagliava apposta poteva chiudere fuori il proprietario dell'account.

**Altro**:

27. Accesso scaduto spiegato male.
28. QR con troppi dati, difficile da inquadrare.
29. Troppe righe scritte per notifiche e contatori: ridotte da 87.000 a 59.000 al giorno con 200 persone.

Emersi solo dopo la pubblicazione, provando il sito vero:

30. Il salvataggio per l'uso senza rete durava oltre 20 secondi: chi chiudeva prima restava con pezzi mancanti. Ora scarica più file insieme e dice quando ha finito (`scorta.service.ts`).
31. Una risposta già in viaggio quando cadeva la rete riportava l'indicatore su «online».
32. **Un difetto del service worker di Angular 20.3**: se la versione nuova si scaricava lentamente, una pulizia ne cancellava i file e poi la dava per installata. L'app non si sarebbe riaperta senza rete. La correzione è in `monta.mjs`, che si ferma se Angular cambia quel codice.
33. Con l'app aperta durante una pubblicazione, una pagina non ancora caricata dava errore, oppure la ricarica si ripeteva a vuoto. Ora si aggiorna una volta sola e riapre la pagina chiesta.
34. Se all'avvio mancava un file, lo schermo restava bianco. Ora l'app riprova da sola e, se non basta, mostra «Riprova» (`assets/avvio.js`).

Emersi con le prove sul motore di Safari:

35. Alla prima apertura la striscia «Salvo l'app…», sparendo, spostava i tasti mentre si toccavano. Ora resta, con «✅ App salvata».
36. Mentre l'app si salvava, registrazione e altre richieste potevano restare in coda dietro ai file. Ora hanno la precedenza e non passano dal service worker.

### Prove

- Server: 45 prove automatiche superate.
- App: 44 prove unitarie superate, lint pulito.
- Browser (Edge, formato telefono): tutti superati. Account 18, gruppo 26, senza rete 23, campo 20, presentazione 30, aggiornamento 13.
- Motore di Safari (WebKit, formato iPhone, su PC): account 18, gruppo 26, senza rete 23, campo 20, presentazione 30, tutti superati. Il QR è letto da una foto e non dalla fotocamera; le notifiche non si possono provare lì.
- Sul sito pubblicato: le stesse prove, tranne quella di aggiornamento, più 5 sulle notifiche vere (Edge su Windows: SOS consegnato in 1-2 secondi).
- Tentativi da estraneo sul sito pubblicato: chat, posizioni e dati del bot non raggiungibili, eventi inventati scartati.
- Non provato su telefoni veri: installazione e arrivo delle notifiche su un Android e un iPhone.

- Bot: un'azione, un errore e un SOS di prova sono stati registrati una volta sola e consegnati a Telegram.

### Dove si trova e come si ripubblica

- Tutto è nel Worker `scoutsafe` su Cloudflare. Il bot è un Worker separato: vedi `CHATLOG.md` del progetto Bot Control Center.
- Per ripubblicare: `node cloud/scripts/pubblica.mjs` (con `--prova` compila e prova soltanto). Dettagli nel README.
- Il codice sta su GitHub, ramo `main`. Ogni push su `main` aggiorna anche il sito GitHub Pages.

### In sospeso

- **Telefoni veri:** installazione, notifiche, fotocamera e uso senza rete su un Android e un iPhone.
- **Consumi:** con circa 200 persone attive ScoutSafe userebbe il 59% delle righe scritte gratuite al giorno. È una stima; quanto scrivono gli altri bot non è misurato. Da verificare nella dashboard di Cloudflare dopo qualche giorno.
- **Messaggi da una tenda all'altra senza Internet:** il QR richiede di stare uno davanti all'altro. Serve un'app nativa con il Bluetooth; studio fatto, sviluppo da decidere.
- **`android/`** contiene ancora la versione 1.
