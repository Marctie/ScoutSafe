# ScoutSafe ⛺

App web per preparare uscite e campi scout e tenere insieme il gruppo, anche senza rete. Si installa su Android, iPhone e computer dal browser, senza store.

- Presentazione e guida all'installazione: https://scoutsafe.marcopeluso99.workers.dev
- App: https://scoutsafe.marcopeluso99.workers.dev/app/
- Manuale per chi la usa: [docs/MANUALE-UTENTE.md](docs/MANUALE-UTENTE.md) (è anche dentro l'app)
- Diario delle modifiche: [CHATLOG.md](CHATLOG.md)

## Che cosa fa

- **Account** obbligatorio: email, password, codice di recupero da conservare.
- **Uscite di gruppo**: destinazione, orari, contatto di emergenza, chat, appello, posizioni condivise, zaino comune, SOS, promemoria e avviso di mancato rientro. Inviti con link, codice o QR.
- **Senza rete**: l'app si apre, ogni azione finisce in una coda sul telefono e parte da sola al ritorno della rete. Inviti e messaggi passano da un telefono all'altro con il QR.
- **Notifiche push** su Android, computer e iPhone (iOS 16.4 o successivo, app installata).
- **Campo**: mappa, rischi ambientali (Open-Meteo e USGS), consiglio nodi, rapporto in PDF, storico e backup sul telefono.

## Struttura

| Cartella | Contenuto |
|---|---|
| `src/` | App Ionic + Angular 20 |
| `src/app/uscite/logica.ts` | Regole delle uscite, senza dipendenze: **le usano sia l'app sia il server**. Una modifica qui vale per entrambi |
| `src/app/services/uscite.service.ts` | Coda delle azioni, sincronizzazione, diretta |
| `src/app/condivisi/` | Mappa, QR, avvisi, barra di stato |
| `public/` | Manifest e icone |
| `docs/` | Manuale (da qui si genera la versione dentro l'app) |
| `cloud/` | Tutto ciò che gira su Cloudflare, con il suo `package.json` |
| `cloud/src/` | Il Worker: `index.ts` (indirizzi `/api`), `registro.ts` (account, notifiche, eventi), `uscita.ts` (una per uscita), `push.ts`, `cripto.ts`, `telemetria.ts` |
| `cloud/sito/` | Pagina di presentazione |
| `cloud/test/`, `cloud/e2e/` | Prove del server e prove con il browser |
| `cloud/public/` | Generata da `monta.mjs`: non si modifica a mano |
| `android/` | Vecchio progetto nativo, **non aggiornato alla versione 2** |

Un solo Worker, `scoutsafe`, serve la presentazione su `/`, l'app su `/app/` e i servizi su `/api/`. I dati stanno in Durable Object con SQLite: `Registro` è uno solo, `UscitaDO` è uno per uscita.

## Provarla in locale

Serve Node.js 22 o successivo. Dentro OneDrive installazione e compilazione sono lentissime: conviene lavorare su una copia fuori, per esempio `%LOCALAPPDATA%\scoutsafe\app`, e riportare qui le modifiche.

```bash
npm ci
cd cloud
npm ci
node scripts/monta.mjs                     # manuale, app e presentazione in cloud/public
npx vite build
npx vite preview --port 4280 --strictPort  # http://localhost:4280
```

In `cloud/.dev.vars` (escluso da git) servono `VAPID_PUBBLICA` e `VAPID_PRIVATA`; per le prove vanno bene le chiavi di esempio in `cloud/vitest.config.ts`. Dopo ogni nuova compilazione il server locale va riavviato, altrimenti cerca i file vecchi.

**Prove del server**, da `cloud/`:

```bash
npx tsc --noEmit
npx vitest run
```

**Prove unitarie dell'app e lint**, dalla cartella principale. Serve un browser basato su Chromium; per usare Edge si indica il suo percorso in `CHROME_BIN`:

```bash
npx ng test --watch=false
npx ng lint
```

**Prove con il browser**, da `cloud/` con il server locale acceso. Usano Microsoft Edge, sono indipendenti e si possono lanciare insieme:

| Comando | Che cosa controlla |
|---|---|
| `node e2e/1-account.mjs` | Registrazione, accesso, password sbagliata, recupero, eliminazione |
| `node e2e/2-gruppo.mjs` | Due telefoni: chat in diretta, coda senza rete, appello, zaino, SOS |
| `node e2e/3-senza-rete.mjs` | Avvio senza rete, inviti e messaggi con il QR, Wi-Fi finto, server guasto |
| `node e2e/4-campo.mjs` | GPS, mappe, rischi, nodi, PDF, backup |
| `node e2e/5-sito.mjs` | Presentazione, istruzioni per dispositivo, collegamenti, icone |
| `node e2e/6-notifiche.mjs` | Notifiche push vere, solo sul sito pubblicato |
| `node e2e/7-aggiornamento.mjs` | Versione nuova pubblicata con l'app aperta, avvio con file mancanti (usa un server suo, basta aver montato) |
| `node e2e/estraneo.mjs` | Che cosa riesce a fare chi non ha un account o non è nell'uscita |
| `node e2e/schermate.mjs` | Produce le immagini per la presentazione |

`MOTORE=webkit` usa il motore di Safari in formato iPhone (la prima volta: `npx playwright-core install webkit`; non vale per le prove 6 e 7). `SITO=https://…` le lancia su un altro indirizzo (creano account e uscite veri), `FOTO=cartella` salva le schermate.

## Pubblicare

```bash
node cloud/scripts/pubblica.mjs --prova   # copia, compila e prova, senza pubblicare
node cloud/scripts/pubblica.mjs           # e in più pubblica
```

Lo script compila, prova e pubblica con `cf`. Serve aver fatto `cf auth login`. Dove lavora:

- se nella cartella da cui parte c'è già `cloud/node_modules`, lavora sul posto;
- altrimenti copia il progetto in `%LOCALAPPDATA%\scoutsafe\costruzione`. Quella cartella si rifà a ogni lancio: non va modificata a mano.

**Chiavi delle notifiche (VAPID).** Si creano da sole alla prima pubblicazione e restano in `%LOCALAPPDATA%\scoutsafe\vapid.dpapi`, cifrate da Windows per l'utente di quel PC. Non vanno rigenerate: se cambiano, tutti devono spegnere e riaccendere le notifiche. Per pubblicare da un altro PC bisogna portarci le stesse chiavi.

Un `git push` su `main` pubblica invece il sito GitHub Pages, che è un'altra copia (vedi [Limiti](#scelte-e-limiti)).

**Funzionamento senza rete.** `scorta.service.ts` porta subito tutta l'app sul telefono. `monta.mjs` corregge un difetto del service worker di Angular: se dopo un aggiornamento di Angular si ferma con «ngsw-worker.js e' cambiato», va ricontrollata quella correzione e rilanciata la prova 7. La compilazione per GitHub Pages non passa da `monta.mjs` e non ha la correzione.

## Collegamento al bot Telegram

Il bot «Scout Safe» sta nel progetto *Bot Control Center* (`Bot Cloudflare/track`). Ogni 30 secondi legge gli eventi dall'ingresso interno `Telemetria` del Worker: è un collegamento tra Worker, da Internet non esiste.

Il bot riceve **chi** (email dell'account), **che cosa**, quando, piattaforma e versione. **Mai** testi, nomi di uscite o campi, luoghi, coordinate o note: possono riguardare minori. Chi aggiunge un evento deve rispettare questa regola e aggiungerlo anche nel bot (`track/src/bots.ts`).

Il telefono può mandare solo i nomi segnati con *, più `errore_js`; chi non ha fatto l'accesso solo `app_aperta`, `app_ripresa`, `app_installata`, `guida_aperta`, `notifiche_permesso` ed `errore_js`. Tutti gli altri li scrive il server quando l'azione avviene davvero: un SOS o un accesso non si possono fingere da fuori. Per aggiungere un evento dal telefono bisogna inserirlo anche in `DAL_TELEFONO` (`cloud/src/registro.ts`).

| Ambito | Eventi |
|---|---|
| App | `app_aperta`* `app_ripresa`* `app_installata`* `guida_aperta`* `sincronizzato`* |
| Account | `registrazione` `login` `login_fallito` `logout` `password_cambiata` `password_recuperata_con_codice` `recupero_password_fallito` `codice_recupero_creato` `account_eliminato` |
| Uscite | `uscita_creata` `uscita_entrato` `uscita_modificata` `uscita_lasciata` `uscita_rientrati` `membro_promosso` `membro_rimosso` `messaggio_inviato` `materiale_aggiornato` `posizione_condivisa` `posizione_tolta` `appello_avviato` `appello_risposto` `invito_condiviso`* `uscita_qr_letta`* `messaggi_qr_mostrati`* `messaggi_qr_letti`* |
| Urgenti | `sos_inviato` `sos_chiuso` |
| Notifiche | `notifiche_permesso`* `push_attivate` `push_disattivate` `notifica_prova` |
| Campo | `gps_permesso`* `gps_rilevato`* `gps_fallito`* `campo_salvato`* `nodi_cercati`* `rischi_analizzati`* `rischi_falliti`* `rapporto_salvato`* `pdf_esportato`* `sessione_eliminata`* `storico_svuotato`* `backup_esportato`* `backup_importato`* `backup_non_valido`* |
| Errori | `errore_js`* (telefono) `errore_server` (Worker) |

Senza rete gli eventi restano sul telefono e arrivano dopo, con l'ora vera. Quelli già consegnati si cancellano dopo 90 giorni.

**Tetti al giorno**, per tutta l'app: 5.000 eventi dai telefoni con account (500 a persona), 800 da chi non ha fatto l'accesso, 300 tentativi falliti di accesso o recupero. Oltre, si scartano in silenzio: l'app non se ne accorge. Le azioni registrate dal server, SOS compresi, non hanno tetto.

## Quanto consuma

Piano gratuito di Cloudflare; i limiti valgono per **tutto l'account**, bot compresi, e ripartono alle 00:00 UTC. Limiti verificati sulla documentazione il 30/12/2026.

Stima per giorno (ScoutSafe più il suo bot):

| Voce | Limite | 30 persone | 200 persone |
|---|---|---|---|
| Richieste ai Worker | 100.000 | 1.000 (1%) | 6.800 (7%) |
| Richieste ai Durable Object | 100.000 | 9.400 (9%) | 29.700 (30%) |
| Durata dei Durable Object | 13.000 GB-s | 80 (1%) | 250 (2%) |
| Righe lette | 5.000.000 | 36.000 (1%) | 111.000 (2%) |
| **Righe scritte** | 100.000 | 14.000 (14%) | **59.000 (59%)** |

Gli altri bot usano già circa un quarto delle richieste: con 200 persone si arriva intorno al 55%. **Il primo limite che si incontra sono le righe scritte.** ScoutSafe da solo reggerebbe circa **200 persone attive nello stesso giorno** restando entro 60.000 righe. Il margine vero **va verificato** nella dashboard di Cloudflare dopo qualche giorno: quanto scrivono gli altri bot non è stato misurato. Superato il limite, fino a mezzanotte UTC i Durable Object non partono, **bot compresi**; l'app continua a funzionare con i dati sul telefono e tiene le azioni in coda.

**Ipotesi**, per persona attiva al giorno: 4 aperture dell'app, 8 sincronizzazioni con 2 uscite, 8 messaggi e altre 3 azioni, 10 eventi dal telefono in 6 invii, 5 controlli delle notifiche, 3 aperture della diretta per 10 minuti in tutto. Uscite da 10 persone, 8 su 10 con le notifiche attive e nessuna con la chat aperta (caso peggiore).

**Da dove vengono i costi**

- Le righe per operazione sono state misurate su `workerd` con lo schema vero: un evento ne scrive 4, più 1 alla consegna e 1 alla cancellazione; il contatore del giorno 1 a invio; un avviso 3 in tutto, qualunque sia il numero dei destinatari; un'iscrizione alle notifiche 3, zero se non è cambiata.
- Il peso maggiore sono gli eventi: circa 10 righe ciascuno, tra ScoutSafe (6) e la memoria del bot (circa 4, stima dal codice).
- I tetti sugli eventi fermano gli abusi, ma non bastano da soli a restare nel limite: raggiunti tutti in un giorno farebbero circa 61.000 righe scritte.
- Il bot fa 2.880 giri al giorno, con 2 richieste ai Durable Object e 2 righe scritte ciascuno, anche se nessuno usa l'app. La lettura della coda usa un indice e non cresce con lo storico.
- La diretta usa WebSocket con ibernazione: tenerla aperta non costa durata, e al «ping» ogni 20 secondi risponde la piattaforma senza svegliare l'oggetto. I messaggi in arrivo contano 1 richiesta ogni 20.
- La durata è stimata, non misurata: 20 ms a richiesta, più tempo per notifiche e password.
- Presentazione, app e immagini sono file statici: gratuiti e senza limite.
- Le chiamate esterne sono al massimo 50 per esecuzione: le notifiche partono a gruppi di 40, il resto nel giro dopo.

## Scelte e limiti

- **Tutto su Cloudflare**, anche gli account: un solo posto da gestire e collegamento diretto con il bot.
- **Nessuna email.** Non c'è un dominio da cui spedirle: l'indirizzo non viene verificato e la password si recupera solo con il codice dato alla registrazione. Chi perde password e codice perde l'account.
- **Niente Bluetooth.** Una web app non può far parlare due telefoni via Bluetooth, e Safari su iPhone non lo offre affatto. Al suo posto c'è il QR.
- **Le notifiche hanno bisogno di Internet** e su iPhone dell'app installata.
- **L'SOS avvisa il gruppo, non i soccorsi**, e parte solo con Internet: l'app lo dice e propone 112 e SMS.
- **La posizione si aggiorna solo con l'app aperta**: è un limite dei browser.
- **`android/` non è stato ricompilato**: contiene ancora la versione 1. L'app da usare è quella installata dal browser.
- **Il sito GitHub Pages** (marctie.github.io/ScoutSafe) resta alla versione 1 fino al prossimo push su `main`.
- Le uscite si cancellano 60 giorni dopo il rientro. Rapporti e storico restano solo sul telefono.
