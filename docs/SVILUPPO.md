# Sviluppare Ferro

[English](DEVELOPMENT.md) · **Italiano** · [Torna al README](../README.it.md)

Prima Ferro si chiamava **IronTrack**: le chiavi di salvataggio, il formato del backup e quello della dieta (`irontrack-diet-v1`)
usano ancora quel nome, così i dati esistenti continuano a funzionare.

## Sviluppo

```bash
bun install        # oppure npm install
bun run dev        # http://localhost:3000
bun run test       # test (vitest)
bun run build      # controllo dei tipi + build di produzione
node scripts/check-contrast.mjs   # contrasto dei colori di tutti i temi (WCAG 4,5:1)
```

Il deploy è automatico su Vercel a ogni push su `main`. L'app è in `/app/` (Vite `base`); la cartella `site/` (pagina di presentazione, informativa, `sw.js` che disattiva il vecchio service worker della radice) viene copiata alla radice di `dist/`. Per l'app Android si compila con `APP_BASE=/`.

## Statistiche anonime

Solo contatori per giorno, senza cookie né identificativi. `site/conta.js` (visite e click sui download del sito) e `src/lib/usage.ts` + `src/services/usage.ts` (aperture dell'app) mandano
a `api/conta`, che somma su Upstash Redis. I numeri si leggono in `/statistiche/`, con l'accesso del proprietario.
Variabili su Vercel: `KV_REST_API_URL`, `KV_REST_API_TOKEN` (database Upstash a Francoforte) e `STATS_OWNER_UID`
(uid Firebase del proprietario). Se cambia cosa viene contato, va aggiornata `site/privacypolicy.html`.

## Temi, logo e icone

Colori, angoli e font di ogni tema sono variabili CSS in `src/index.css` (`html[data-theme][data-mode]`);
la scelta è in `src/lib/theme.ts` e uno script in `index.html` la applica prima del primo disegno.
Le icone dell'app (SVG, PNG e un manifest per tema) sono in `public/icons/` e si rigenerano con:

**Tema Caselle** (predefinito dalla 2.17.0; chi aveva scelto un tema lo tiene). È l'unico che cambia anche la disposizione
di Allenamento (`hooks/useCells.ts`):
- `components/workout/CellPanel.tsx`: riquadro in alto con carico, recupero, record e una casella per serie; si restringe
  scorrendo. Il disegno su canvas è in `cellDisplay.ts`, cifre e abbinamento delle caselle in `lib/cells.ts` (con test).
  Durante il recupero ridisegna 10 volte al secondo, da fermo mai.
- `LoadWheel.tsx`: striscia del carico. Il valore d'arrivo si salva quando si alza il dito, non alla fine della corsa.
- `CellSetLogger.tsx`: serie, striscia e pulsante grande; le parti comuni con gli altri temi stanno in `SetLogger.tsx`.
- Giorno, settimana, elenco degli esercizi e battito sono nel pannello aperto dalla testata (`#header-slot` in `AppShell.tsx`).
- L'arancione indica solo la serie da fare, i record e la fine del recupero.

```bash
node scripts/make-icons.mjs   # serve sharp (npm i -g sharp)
node scripts/indexnow.mjs     # dopo pagine nuove: avvisa Bing e gli altri motori (IndexNow)
```

Un'app già installata tiene l'icona che aveva al momento dell'installazione: è un limite di Android e iOS.

## Aggiornare la libreria esercizi

```bash
bun run update-exercises
```

Poi aggiorna `LIBRARY_COMMIT` in `src/lib/exerciseLibrary.ts` con l'ultimo commit di free-exercise-db,
così le foto corrispondono ai dati.

## Google Health (peso, massa grassa, frequenza cardiaca, allenamenti, pasti)

Le vecchie API Fitbit vengono spente a fine ottobre 2026 (e non si possono più registrare nuove app): il collegamento usa la **Google Health API** (v4),
con lo stesso login Google dell'app. Non serve registrare nessuna app esterna.

Nel progetto Google Cloud (una volta sola):
1. abilitare **Google Health API** (`health.googleapis.com`);
2. in *Google Auth Platform → Accesso ai dati* aggiungere gli ambiti
   `googlehealth.health_metrics_and_measurements.readonly`, `googlehealth.health_metrics_and_measurements.writeonly`,
   `googlehealth.activity_and_fitness.writeonly` e `googlehealth.nutrition.writeonly` (pasti);
3. aggiungere gli account tra gli *utenti di prova* (fino a 100; oltre serve la verifica di Google).

Nell'app: icona account → *Dati salute* → *Google Health* → *Collega Google Health*. L'account Google deve avere un profilo
Google Health (app Google Health sul telefono, "Accedi con Google", oppure migrazione dell'account Fitbit).
Il permesso dura circa un'ora: poi compare "Ricollega Google Health". L'invio dei pasti si attiva con «Invia i pasti a Google Health»
(dopo averlo attivato serve ricollegare per accettare il nuovo permesso). Tutto il codice sta in `src/services/googleHealth.ts`
e `src/lib/healthNutrition.ts`.

Battito automatico (`src/lib/autoHeartRate.ts`, ciclo in `useHealthSync`): con Google Health o Health Connect collegati, Ferro cerca da solo
il battito degli allenamenti degli ultimi 7 giorni quando si apre, quando si torna nell'app e ogni 5 minuti finché è aperta. Salva media e massimo
solo quando i battiti arrivano fino alla fine dell'allenamento (dopo 12 ore accetta anche una parte). Si spegne da *Dati salute*.

## Google Sheets e scheda del coach

Il foglio deve essere condiviso con il tuo account come **Editor**. Nell'app: *Scheda → Collega la scheda del coach*.
L'app riconosce righe `GIORNO 1`, colonne `1 SETT.`…`6 SETT.`, intestazioni di sezione (`PROGRESSIONE SERIE X REP RIP. 2'`) e gli esercizi.

Foto dei progressi (*Progressi → Misure → Foto per il coach*): le immagini vanno nel Google Drive dell'atleta (`src/services/googleDrive.ts`, basta l'ambito
`drive.file`), in una cartella condivisa in sola lettura con il coach; nel foglio Ferro aggiunge la scheda «Foto app» con i collegamenti.
In `users/{uid}.photos` restano solo date, note e id dei file. Serve l'**API di Google Drive attiva** nel progetto Google Cloud.

## Pasti

- **Valori dei prodotti** (`src/lib/offMap.ts`, `checkNutrition`): quelli di Open Food Facts li scrivono le persone e a volte sono sbagliati.
  Calorie mancanti o a zero si calcolano dai macro (solo se ci sono tutti e tre, e si mostrano con «≈»); i kJ scritti al posto delle kcal
  si convertono; quello che non torna si segnala. Se le calorie non si possono sapere si chiedono: mai salvare 0 al loro posto.
- **Codici a barre** (`src/services/barcodeDetector.ts`): lettore del browser se c'è, altrimenti ZXing in WebAssembly (iPhone e altri).
  Il file `.wasm` (circa 1 MB) sta sul nostro sito, fuori dalla cache iniziale, e si scarica quando si apre la fotocamera.
  `zxing-wasm` deve restare alla versione richiesta da `barcode-detector`.
- **Pasto da un assistente** (`src/lib/mealLink.ts`, `src/hooks/useMealLink.ts`, `site/pasto/`): Claude o un altro assistente prepara
  `https://ferroworkout.com/pasto/#pasto=pranzo&cibo=Nome;grammi;kcal;proteine;carboidrati;grassi;fibre;zuccheri;sale`.
  I dati stanno dopo il `#`, che il browser non manda al server: nella pagina `/pasto/` non vanno aggiunti contatori o script esterni.
  Ferro mostra sempre il pasto da confermare. Le istruzioni per l'assistente sono in `MEAL_LINK_PROMPT`: se cambia il formato, cambiano insieme.
  Il link apre l'app Android solo dalle versioni con il percorso `/pasto` nel manifest (`scripts/patch-android.mjs`).

## Collegamento con Claude, ChatGPT e Gemini (MCP)

La persona aggiunge `https://ferroworkout.com/mcp` come connettore personalizzato nell'assistente, entra in Ferro e sceglie i permessi. Codice in `api/_lib/mcp/`.

- **Attivazione**: su Vercel serve `FERRO_MCP_KEY` (32 byte, comando in `.env.example`), più `VITE_FIREBASE_API_KEY` che c'è già. Senza chiave il server risponde 503.
  Cambiare la chiave scollega tutti.
- **Accesso** (`oauth.js`, pagina `/collega/` in `src/collega/`): OAuth 2.1 con PKCE. Sono ammesse solo le applicazioni ufficiali: nessun altro può usare la pagina di consenso di Ferro.
  Claude e ChatGPT si presentano con la loro scheda pubblica (`claude.ai/oauth/…`, `chatgpt.com/oauth/…`). Gemini pretende la registrazione (`/api/oauth/registra`):
  non salva niente e riconosce Google dall'indirizzo di ritorno `…/user_bound_custom-mcp-<account>-ferroworkout_com`, da aggiornare se cambia il dominio.
  Il gettone di rinnovo cambia a ogni uso, tranne per Gemini: Google chiede di non cambiarlo.
  I gettoni sono cifrati e contengono l'accesso Firebase della persona: nessuna chiave di amministrazione, valgono sempre le regole di `firestore.rules`.
- **Permessi** in `users/{uid}.assistants.{id}`, riletti a ogni richiesta: togliere il campo scollega subito. I dati sulla salute vogliono sia il consenso di Ferro sia quello del collegamento.
- **Strumenti** (`strumenti.js`): quelli `get_*` e `search_*` leggono; quelli `propose_*` scrivono solo in `users/{uid}.proposals`.
  L'app rilegge tutto da capo (`src/lib/assistant.ts`) e salva dopo la conferma (`src/components/assistant/`). Uno strumento nuovo che scrive segue la stessa strada.
- **Scheda del coach**: l'assistente non la modifica e non scrive nel foglio. Una scheda sua prende il posto di quella attuale, che resta in `previousProgram` e si riprende da Scheda.
- **Chi può usarlo** (dicembre 2026): Claude con i connettori personalizzati; ChatGPT, per OpenAI, con i piani Business, Enterprise ed Edu; Gemini, per Google,
  dai 18 anni, negli Stati Uniti e in inglese. Alcuni account fuori da questi limiti hanno già la voce.
- **Prove**: `src/lib/__tests__/mcp.test.ts` e `e2e/assistant.spec.ts` (con gli emulatori: `FERRO_MCP_EMULATOR=1`, ignorato su Vercel).

## Firebase

La configurazione è in `src/services/firebase.ts`; la chiave API arriva dalla variabile `VITE_FIREBASE_API_KEY`
(su Vercel, nel secret `FIREBASE_API_KEY` di GitHub Actions e in `.env.local` per lo sviluppo, vedi `.env.example`).
La chiave finisce comunque nell'app scaricata: la protezione vera sono le restrizioni della chiave in Google Cloud
(referrer HTTP e API consentite) e le regole di `firestore.rules`.
Dopo il deploy su Vercel, aggiungi il dominio in *Authentication → Impostazioni → Domini autorizzati*.

Le regole di `firestore.rules` (che includono `users/{uid}/meals`) vanno **ripubblicate a mano** dopo ogni modifica:
console Firebase → *Firestore → Regole* → incolla il file → *Pubblica*. `firebase.json` serve agli
emulatori dei test e `.firebaserc` non c'è, quindi `firebase deploy` richiede prima di scegliere un progetto.

## Ferro Plus (funzioni in prova)

Colori e stili di cifre, raccolte di suoni, metronomo delle ripetizioni, Non disturbare a profili (solo app Android, da
Android 10) e statistiche avanzate. Si vedono solo con un account acceso a mano: nel codice e nelle build non c'è nessun account.

- **Accendere un account**: console Firebase → *Firestore* → raccolta `plus`, documento con l'UID dell'account (si legge in
  *Authentication*), campo `active` di tipo *boolean* = `true`. Con `false`, o senza documento, Plus è spento.
- **Regole**: ognuno legge solo il proprio documento e nessuna app può scriverlo (`firestore.rules`, da ripubblicare a mano).
- **Codice**: `src/lib/plus.ts`, `src/services/plus.ts`, `src/hooks/usePlus.ts`; pannello in `src/components/layout/PlusPanel.tsx`;
  Non disturbare in `src/services/dnd.ts` e `native/android/**/dnd`.
- È un blocco dell'interfaccia: il codice è pubblico e chi modifica l'app può accenderlo sul proprio dispositivo.

## Proposta del carico

`src/lib/progression.ts` (`proposeLoad`) confronta l'ultima seduta di un esercizio con la prescrizione della settimana in cui è stata fatta
e propone un passo in più (`lib/weightStep.ts`) o circa il 10% in meno dopo due sedute mancate con lo stesso carico. Il riquadro
(`LoadProposalCard`) sta sopra le serie finché non se ne completa una: **i pesi cambiano solo toccando «Usa»**.
Nel tema Caselle resta nascosto durante il recupero, per non spingere la striscia del carico sotto «Completa serie».
Carichi e percentuali del coach, cedimento, serie al massimo, corpo libero, blocchi, giorno bonus e sedute importate non ricevono proposte.

## Figura da toccare, calendario e dischi

- **Figura** (`BodyPicker.tsx`, zone → muscoli in `bodyToLibrary`): filtra la libreria e la sostituzione di un esercizio. Se il tocco cade fuori
  da un muscolo vale il più vicino. La sostituzione parte dal muscolo principale dell'esercizio e aggiunge gli esercizi con la guida (`lib/swapByMuscle.ts`).
- **Calendario** (`TrainingCalendar.tsx`, `lib/trainingCalendar.ts`): in Progressi, un giorno toccato apre la sua prima seduta nello storico.
- **Dischi e riscaldamento** (`PlatesCard.tsx`, `lib/plates.ts`): solo per esercizi con il bilanciere e carichi totali (non «per lato»).
  Sono suggerimenti: non cambiano il carico, non si salvano nella seduta e la nota di riscaldamento della scheda viene prima.
  Peso del bilanciere (per esercizio) e dischi della palestra restano sul dispositivo (`irontrack:bars`, `irontrack:plates`).

## Animazioni e vibrazioni

- **Molle**: `src/lib/motion.ts` calcola le molle (rigidezza e smorzamento, valori Material 3 Expressive) e le mette in
  `--spring-fast` e `--spring-normal` come curve `linear()`; le riserve stanno in `src/index.css`. Rimbalzano posizione e
  misura, mai colori e trasparenze. Per animare da codice: `animate`, `animateSpring`, `pop`; rispettano «riduci movimento».
- **Numeri grandi** (`NumberStepper`): i salti contano fino al valore (`src/lib/countUp.ts`, 380 ms, il valore vero cambia
  subito); al limite il numero cede sotto il dito e torna con una molla.
- **Pressione dei pulsanti**: `installPress()` vale per tutti i `button`; non aggiungere `active:scale-*`.
- **Vibrazioni**: `haptic('…')` di `src/services/haptics.ts`; i disegni (durata e forza) sono in `src/lib/haptics.ts`. Nell'app
  Android le esegue `native/android/**/haptics`, nel browser resta `navigator.vibrate` senza forza. Serve il permesso
  `VIBRATE`, aggiunto da `scripts/patch-android.mjs`.
- **Tasto Indietro** (app Android): ogni `Sheet` si iscrive a `src/lib/backStack.ts`; senza pannelli si torna ad Allenamento,
  poi l'app va in secondo piano (`src/services/appState.ts`).
- **Avvio Android**: `native/android/**/look` tiene la schermata di avvio finché `appReady()` (al massimo 3 s) e ricorda il
  fondo del tema per l'avvio dopo.
  Se il telefono è in un'altra modalità (chiaro, con Ferro scuro) `StartScreen` disegna subito una sua schermata con il fondo di Ferro.

## App Android

Lo stesso codice del sito, impacchettato con Capacitor (`capacitor.config.json`, `scripts/patch-android.mjs`, codice
nativo in `native/android`). Non è su Google Play: l'APK si scarica dal sito, che punta sempre all'ultima Release
(`releases/latest/download/ferro-release.apk`).

- **Nuova versione**: aggiorna `version` in `package.json`, poi lancia *Actions → Android → Run workflow* con la versione
  (per esempio `v2.10.0`), oppure pubblica un tag con quel nome. `.github/workflows/android.yml` crea la Release con l'APK firmato.
- **Avviso nell'app**: all'apertura l'app Android chiede a GitHub l'ultima Release e, se è più nuova, mostra «Aggiorna»
  (`src/lib/appUpdate.ts`, `src/components/layout/UpdateBanner.tsx`). Le build di prova (ramo `android-build`) non controllano.
- **Firma**: senza i segreti `ANDROID_KEYSTORE_*` l'APK è firmato con una chiave di debug e non si installa sopra la
  versione ufficiale. Chi pubblica una sua versione deve cambiare `appId` e nome.

### Notifica con i pulsanti e app per l'orologio

L'allenamento in corso si può seguire dalla notifica («Serie fatta», «+30 s», «Salta») e da un orologio Wear OS 3 o successivo
(Pixel Watch, Galaxy Watch 4 e successivi). Una sola regola: **decide la pagina web**, notifica e orologio mandano comandi.

- `src/lib/workoutModel.ts`: il modello che la pagina manda (`workoutModel`) e i comandi che riceve (`applyCommands`).
- `native/android/shared/…/WorkoutModel.java`: la stessa logica in Java, per quando la pagina è sospesa o l'app è chiusa.
  Le due versioni devono dare lo stesso risultato: lo controllano gli stessi casi, `shared/src/test/resources/workout-cases.json`,
  in vitest e in JUnit. Chi cambia una versione aggiunge un caso e cambia anche l'altra.
- `native/android/app/…/workout/`: `WorkoutStore` (modello salvato e coda dei comandi non ancora confermati dalla pagina),
  `WorkoutNotice` e `WorkoutActionReceiver` (notifica), `WatchLink` e `WatchListener` (orologio).
- `native/android/wear/`: l'app dell'orologio, modulo `:wear` dello stesso progetto. Deve avere **lo stesso pacchetto e la stessa
  firma** dell'app sul telefono, altrimenti i due non si vedono. I dati passano dal Data Layer di Google Play Services
  (`/ferro/state`, `/ferro/cmds`, `/ferro/hr`), senza server di Ferro.
- Il battito dell'orologio si legge solo se scelto in *Allenamento → cuore → Usa il battito dell'orologio*, con il consenso ai dati sanitari.
- Prove: workflow «Test orologio» (emulatore Wear OS, con le schermate negli artifact). Vibrazione, battito, batteria e
  collegamento Bluetooth si provano solo su un orologio vero.
- `android.yml` mette l'APK dell'orologio negli Artifacts (`ferro-wear-release.apk`) ma non nelle Release. Si installa con
  `adb install` dopo aver attivato il debug Wi-Fi sull'orologio.

## Struttura

```
src/
  components/   workout, program, nutrition, exercise, progress, layout, onboarding, ui
  hooks/        useAppData (dati), useHealthSync, useSheetsSync, useLibrary, usePWA, useMediaQuery
  services/     firebase, googleSheets, googleHealth, healthConnect, openFoodFacts, normalize, localStore
  lib/          prescription, stats, csv, tcx, coachSheet, sheetWrite, measuresSheet, healthMath,
                nutrition, healthNutrition, offMap, theme (con test in __tests__)
  data/         scheda di partenza
scripts/        update-exercises, patch-android, make-icons, check-contrast
site/           pagina di presentazione (radice del sito), informativa, immagini e font
.github/        workflow Android (APK/AAB)
public/icons/   icone e manifest per tema
```
