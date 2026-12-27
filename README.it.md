# Ferro: app gratis e open source per la scheda di palestra, collegata al Google Sheet del coach

[English](README.md) · **Italiano**

[![Ultima versione](https://img.shields.io/github/v/release/JackMagna/ferro?label=versione)](https://github.com/JackMagna/ferro/releases/latest)
[![Licenza: GPL-3.0](https://img.shields.io/github/license/JackMagna/ferro?label=licenza)](LICENSE)

**Ferro** è un'app per seguire la scheda di allenamento in palestra su Android, iPhone e browser. Legge la scheda che il
coach tiene su Google Sheets, ti guida serie per serie e riscrive nel foglio i carichi che hai usato.
Non hai un coach? Crei la scheda direttamente nell'app. È gratis, senza pubblicità, funziona offline e non obbliga a creare un account.

**[Apri l'app](https://ferroworkout.com/app/)** ·
**[Scarica l'APK per Android](https://github.com/JackMagna/ferro/releases/latest/download/ferro-release.apk)** ·
[Sito](https://ferroworkout.com/) ·
[Per i coach](https://ferroworkout.com/coach/)

<p align="center">
  <img src="site/sito/img/allenamento-classico-dark.webp" width="24%" alt="App palestra Ferro: serie di pressa 45° con il timer di recupero">
  <img src="site/sito/img/scheda-classico-dark.webp" width="24%" alt="Scheda di allenamento importata dal Google Sheet del coach">
  <img src="site/sito/img/progressi-brace-dark.webp" width="24%" alt="Progressi dei carichi e misure del corpo in Ferro">
  <img src="site/sito/img/pasti-grafite-light.webp" width="24%" alt="Diario alimentare con calorie e macro in Ferro">
</p>

L'app è in italiano, inglese, spagnolo, francese e tedesco.

## Cosa fa

### Allenamento in palestra
- Segni serie, ripetizioni e carichi, con **timer di recupero** automatico, record personali e nota della volta scorsa in vista.
- Dropset, serie per lato e sostituzione al volo di un esercizio quando la macchina è occupata.
- Nell'app Android **Serie fatta**, **+30 s** e **Salta** sono nella notifica dell'allenamento, con una vibrazione diversa per ogni evento.
- Timer per **AMRAP, EMOM, Tabata e For Time**; si registrano anche corsa, nuoto e tenute a tempo.
- Frequenza cardiaca da fascia Bluetooth (app Android, oppure Chrome su Android e computer), o importata da sola dopo l'allenamento con Health Connect.
- Giorno bonus con gli esercizi saltati durante la settimana.

### Scheda del coach da Google Sheets
- Importi la scheda dal foglio che il coach usa già: giorni, esercizi, serie e ripetizioni per settimana, carichi, recuperi e note.
- Carichi e misure tornano nel foglio. **Le serie e le ripetizioni scritte dal coach restano come sono.**
- Se il coach cambia la scheda, Ferro mostra le differenze prima di aggiornarla.
- Mandi al coach le **foto dei progressi** dal tuo Google Drive, e gli togli l'accesso quando vuoi.
- Riconosce anche i fogli in inglese, per esempio la colonna `Day` o le colonne `Set 1, Set 2, Set 3`.
- Il coach può mandare un link o un codice QR che apre la scheda già collegata.

### Libreria di esercizi
- Oltre 800 esercizi con foto e mappa dei muscoli, da [free-exercise-db](https://github.com/yuhonas/free-exercise-db).
- 111 schede di esecuzione animate in italiano, dalla libreria aperta [ferro-esercizi](https://github.com/JackMagna/ferro-esercizi).

### Dieta, calorie e macro
- Diario alimentare con calorie, macro e acqua, e **lettore di codici a barre** con i dati di [Open Food Facts](https://world.openfoodfacts.org), anche su iPhone, con i grammi di ogni prodotto.
- La dieta della nutrizionista diventa un elenco di pasti da spuntare. Nell'app non c'è IA: ti dà un prompt da usare con il servizio che preferisci.

### Collegamenti con salute e fitness
- **Health Connect** (app Android): entrano peso, massa grassa, frequenza cardiaca e allenamenti dell'orologio; escono allenamenti, pesate e pasti.
- **Apple Salute** (iPhone): peso, massa grassa, calorie e macro con due Comandi rapidi.
- **Google Health**: attivo per gli account di prova finché Google non completa la verifica.
- **Strava e Garmin**: esporti ogni seduta in un file TCX.
- **Strong e Hevy**: importi lo storico degli allenamenti.

### I tuoi dati
- Senza account i dati di allenamento restano sul dispositivo, con backup automatico. Ferro conta solo le aperture, in forma anonima e disattivabile.
- Con l'accesso Google o email si sincronizza nel tuo spazio privato. Puoi esportare o eliminare tutto quando vuoi.

## Installazione

| Dispositivo | Come si fa |
|---|---|
| Android | Scarica l'[APK](https://github.com/JackMagna/ferro/releases/latest/download/ferro-release.apk) e aprilo. L'app avvisa quando esce una versione nuova. |
| iPhone e iPad | Apri l'[app](https://ferroworkout.com/app/) in Safari, poi *Condividi → Aggiungi alla schermata Home*. |
| Computer | Apri l'[app](https://ferroworkout.com/app/) nel browser. |

Health Connect, i widget e la notifica dell'allenamento ci sono solo nell'app Android, che non è ancora su Google Play.

## Domande frequenti

**Ferro è davvero gratis?**
Sì. Non ci sono abbonamenti, pubblicità o funzioni a pagamento.

**Il coach deve installare qualcosa?**
No. Condivide il suo Google Sheet con te come *Editor* e continua a lavorarci come prima.

**Posso usarla senza coach o senza Google Sheets?**
Sì. Crei e modifichi la scheda direttamente nell'app.

**Posso passare a Ferro da Strong o Hevy?**
Sì. Esporti lo storico da Strong o Hevy e lo importi in *Progressi*. Ferro mostra un'anteprima e salta i doppioni.

**Funziona offline?**
Sì. Segni le serie anche senza campo; se usi un account, si sincronizzano quando torna la connessione.

## Sviluppo

Ferro è una PWA in React, TypeScript, Vite, Tailwind CSS e Firebase, impacchettata per Android con Capacitor.

```bash
bun install
bun run dev        # http://localhost:3000/app/
bun run test       # test (vitest)
bun run build      # controllo dei tipi + build di produzione
```

Configurazione, formato del foglio Google, Firebase, build Android e struttura del progetto sono nella [guida per lo sviluppo](docs/SVILUPPO.md).
Hai trovato un errore o hai un'idea? [Apri una segnalazione](https://github.com/JackMagna/ferro/issues).

## Licenza

[GPL-3.0-or-later](LICENSE): puoi usare, modificare e ridistribuire Ferro; chi distribuisce una versione modificata
deve pubblicarne il codice con la stessa licenza. Librerie e dati di terzi hanno le loro licenze (`site/licenze.html`).
