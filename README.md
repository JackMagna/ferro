# Ferro: free, open-source gym workout tracker that syncs with your coach's Google Sheet

**English** · [Italiano](README.it.md)

[![Latest release](https://img.shields.io/github/v/release/JackMagna/ferro)](https://github.com/JackMagna/ferro/releases/latest)
[![License: GPL-3.0](https://img.shields.io/github/license/JackMagna/ferro)](LICENSE)

**Ferro** is a workout tracker for Android, iPhone and the browser. It reads the training program your coach keeps in
Google Sheets, guides you set by set at the gym and writes the weights you lifted back into the sheet.
No coach? Build your own program in the app. It is free, has no ads, works offline and does not require an account.

**[Open the app](https://ferroworkout.com/app/)** ·
**[Download the Android APK](https://github.com/JackMagna/ferro/releases/latest/download/ferro-release.apk)** ·
[Website](https://ferroworkout.com/en/) ·
[For coaches (in Italian)](https://ferroworkout.com/coach/)

<p align="center">
  <img src="site/sito/img/allenamento-classico-dark.webp" width="24%" alt="Ferro workout tracker: logging leg press sets with the rest timer running">
  <img src="site/sito/img/scheda-classico-dark.webp" width="24%" alt="Gym training program imported from a coach's Google Sheet">
  <img src="site/sito/img/progressi-brace-dark.webp" width="24%" alt="Strength progress and body measurements in Ferro">
  <img src="site/sito/img/pasti-grafite-light.webp" width="24%" alt="Food diary with calories and macros in Ferro">
</p>

The app is available in English, Italian, Spanish, French and German.

## Features

### Workout tracker
- Log sets, reps and weight, with an automatic **rest timer**, personal records and last session's notes in view.
- Drop sets, left and right sides, and on-the-fly exercise swaps when a machine is taken.
- In the Android app, **Set done**, **+30 s** and **Skip** are in the workout notification, with a distinct vibration for each event.
- Timers for **AMRAP, EMOM, Tabata and For Time**; running, swimming and timed holds are tracked too.
- Heart rate from a Bluetooth strap (Android app, or Chrome on Android and desktop), or imported automatically after the workout through Health Connect.
- A bonus day that collects the exercises you skipped during the week.

### Training programs from Google Sheets
- Import the program from the sheet your coach already uses: days, exercises, weekly sets and reps, loads, rest and notes.
- Your weights and body measurements go back into the sheet. **The sets and reps your coach wrote stay as they are.**
- When the coach changes the program, Ferro shows what changed before updating.
- Send your coach **progress photos** from your own Google Drive, and remove their access at any time.
- English sheets are understood too, such as a `Day` column or `Set 1, Set 2, Set 3` columns.
- Coaches can send a link or a QR code that opens the program already connected.

### Exercise library
- 800+ exercises with photos and a muscle map, from [free-exercise-db](https://github.com/yuhonas/free-exercise-db).
- 111 animated exercise guides (text in Italian) from the open [ferro-esercizi](https://github.com/JackMagna/ferro-esercizi) library.

### Nutrition and calorie tracking
- Food diary with calories, macros and water, plus a **barcode scanner** backed by [Open Food Facts](https://world.openfoodfacts.org), on iPhone too, with the grams of each product.
- Your nutritionist's diet plan, turned into meals to tick off. There is no AI inside the app: it gives you a prompt to use with the service you prefer.

### Health and fitness integrations
- **Health Connect** (Android app): weight, body fat, heart rate and watch workouts in; workouts, weigh-ins and meals out.
- **Apple Health** (iPhone): weight, body fat, calories and macros through two Shortcuts.
- **Google Health**: available to test accounts until Google completes its review.
- **Strava and Garmin**: export any session as a TCX file.
- **Strong and Hevy**: import your workout history.

### Your data
- Without an account, your training data stays on your device, with automatic backups. Ferro only counts app opens, anonymously, and you can turn it off.
- With Google or email sign-in, it syncs to your private space. You can export or delete it at any time.

## Install

| Device | How |
|---|---|
| Android | Download the [APK](https://github.com/JackMagna/ferro/releases/latest/download/ferro-release.apk) and open it. The app tells you when a new version is out. |
| iPhone and iPad | Open the [app](https://ferroworkout.com/app/) in Safari, then *Share → Add to Home Screen*. |
| Computer | Open the [app](https://ferroworkout.com/app/) in your browser. |

Health Connect, home screen widgets and the workout notification are only in the Android app, which is not on Google Play yet.

## FAQ

**Is Ferro really free?**
Yes. There is no subscription, no ads and no paid tier.

**Does my coach have to install anything?**
No. They share their Google Sheet with you as *Editor* and keep working in it as before.

**Can I use it without a coach or without Google Sheets?**
Yes. Create and edit your program directly in the app.

**Can I switch from Strong or Hevy?**
Yes. Export your history from Strong or Hevy and import it in *Progress*. Ferro shows a preview and skips duplicates.

**Does it work offline?**
Yes. Log your sets without signal; if you use an account, they sync when the connection is back.

## Development

Ferro is a PWA built with React, TypeScript, Vite, Tailwind CSS and Firebase, packaged for Android with Capacitor.

```bash
bun install
bun run dev        # http://localhost:3000/app/
bun run test       # unit tests (vitest)
bun run build      # type check + production build
```

Setup, Google Sheets format, Firebase, Android builds and project structure are in the [development guide](docs/DEVELOPMENT.md).
Found a bug or have an idea? [Open an issue](https://github.com/JackMagna/ferro/issues).

## License

[GPL-3.0-or-later](LICENSE): you can use, modify and redistribute Ferro; anyone distributing a modified version
must publish its source code under the same license. Third-party libraries and data have their own licenses (`site/licenze.html`).
