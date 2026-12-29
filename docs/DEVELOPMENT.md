# Developing Ferro

**English** · [Italiano](SVILUPPO.md) · [Back to the README](../README.md)

Ferro used to be called **IronTrack**: the storage keys, the backup format and the diet format (`irontrack-diet-v1`) still use
that name, so existing data keeps working.

## Development

```bash
bun install        # or npm install
bun run dev        # http://localhost:3000
bun run test       # tests (vitest)
bun run build      # type check + production build
node scripts/check-contrast.mjs   # color contrast of all themes (WCAG 4.5:1)
```

Deployment to Vercel is automatic on every push to `main`. The app lives in `/app/` (Vite `base`); the `site/` folder (landing page and its translations in `site/en`, `site/es`, `site/fr`, `site/de`, privacy policy, `sw.js` that disables the old root service worker) is copied to the root of `dist/`. The Android app is built with `APP_BASE=/`.

## Anonymous statistics

Daily counters only, with no cookies or identifiers. `site/conta.js` (site visits and download clicks) and `src/lib/usage.ts` + `src/services/usage.ts` (app opens)
post to `api/conta`, which adds them up in Upstash Redis. The numbers are shown at `/statistiche/`, with the owner's login.
Variables on Vercel: `KV_REST_API_URL`, `KV_REST_API_TOKEN` (Upstash database in Frankfurt) and `STATS_OWNER_UID`
(the owner's Firebase uid). If what gets counted changes, update `site/privacypolicy.html`.

## Themes, logo and icons

Colors, corner radii and fonts of each theme are CSS variables in `src/index.css` (`html[data-theme][data-mode]`);
the choice is in `src/lib/theme.ts` and a script in `index.html` applies it before the first paint.
The app icons (SVG, PNG and one manifest per theme) are in `public/icons/` and are regenerated with:

```bash
node scripts/make-icons.mjs   # needs sharp (npm i -g sharp)
node scripts/indexnow.mjs     # after adding pages: tells Bing and other engines (IndexNow)
```

An already installed app keeps the icon it had when it was installed: this is an Android and iOS limitation.

## Updating the exercise library

```bash
bun run update-exercises
```

Then update `LIBRARY_COMMIT` in `src/lib/exerciseLibrary.ts` with the latest free-exercise-db commit,
so the photos match the data.

## Google Health (weight, body fat, heart rate, workouts, meals)

The old Fitbit APIs are shut down at the end of October 2026 (and new apps can no longer be registered): the connection uses the **Google Health API** (v4),
with the same Google sign-in as the app. No external app needs to be registered.

In the Google Cloud project (once):
1. enable the **Google Health API** (`health.googleapis.com`);
2. in *Google Auth Platform → Data access* add the scopes
   `googlehealth.health_metrics_and_measurements.readonly`, `googlehealth.health_metrics_and_measurements.writeonly`,
   `googlehealth.activity_and_fitness.writeonly` and `googlehealth.nutrition.writeonly` (meals);
3. add the accounts as *test users* (up to 100; beyond that Google verification is required).

In the app: account icon → *Health data* → *Google Health* → *Connect Google Health*. The Google account must have a
Google Health profile (Google Health app on the phone, "Sign in with Google", or migration of the Fitbit account).
The permission lasts about an hour: then "Reconnect Google Health" appears. Sending meals is enabled with «Send meals to Google Health»
(after enabling it you need to reconnect to accept the new permission). All the code is in `src/services/googleHealth.ts`
and `src/lib/healthNutrition.ts`.

Automatic heart rate (`src/lib/autoHeartRate.ts`, loop in `useHealthSync`): with Google Health or Health Connect connected, Ferro looks up
the heart rate of the last 7 days' workouts on opening, on returning to the app and every 5 minutes while open. Average and maximum are saved
only once the samples reach the end of the workout (after 12 hours a partial set is accepted). It can be turned off in *Health data*.

## Google Sheets and the coach's program

The sheet must be shared with your account as **Editor**. In the app: *Program → Connect the coach's program*.
The app recognizes `GIORNO 1` rows, `1 SETT.`…`6 SETT.` columns, section headers (`PROGRESSIONE SERIE X REP RIP. 2'`) and the exercises.

Progress photos (*Progress → Measurements → Photos for your coach*): images go to the athlete's Google Drive (`src/services/googleDrive.ts`, the `drive.file`
scope is enough), in a folder shared read-only with the coach; Ferro adds a «Foto app» tab with the links to the sheet.
`users/{uid}.photos` only holds dates, notes and file ids. The **Google Drive API must be enabled** in the Google Cloud project.

## Meals

- **Product values** (`src/lib/offMap.ts`, `checkNutrition`): Open Food Facts data is entered by people and is sometimes wrong.
  Missing or zero calories are calculated from the macros (only when all three are there, shown with "≈"); kJ written in place of kcal
  are converted; anything that doesn't add up is flagged. If calories can't be known, the app asks: never save 0 instead.
- **Barcodes** (`src/services/barcodeDetector.ts`): the browser's reader if there is one, otherwise ZXing in WebAssembly (iPhone and others).
  The `.wasm` file (about 1 MB) is served from our site, is not precached, and is downloaded when the camera opens.
  `zxing-wasm` must stay at the version required by `barcode-detector`.
- **Meal from an assistant** (`src/lib/mealLink.ts`, `src/hooks/useMealLink.ts`, `site/pasto/`): Claude or another assistant prepares
  `https://ferroworkout.com/pasto/#pasto=pranzo&cibo=Name;grams;kcal;protein;carbs;fat;fibre;sugar;salt`.
  The data comes after the `#`, which browsers don't send to the server: don't add counters or external scripts to the `/pasto/` page.
  Ferro always shows the meal for confirmation. The assistant's instructions are in `MEAL_LINK_PROMPT`: if the format changes, change both.
  The link opens the Android app only from versions that have the `/pasto` path in the manifest (`scripts/patch-android.mjs`).

## Claude, ChatGPT and Gemini connection (MCP)

People add `https://ferroworkout.com/mcp` as a custom connector in the assistant, sign in to Ferro and choose the permissions. Code in `api/_lib/mcp/`.

- **Setup**: Vercel needs `FERRO_MCP_KEY` (32 bytes, command in `.env.example`) plus the existing `VITE_FIREBASE_API_KEY`. Without the key the server answers 503.
  Changing the key disconnects everyone.
- **Sign-in** (`oauth.js`, `/collega/` page in `src/collega/`): OAuth 2.1 with PKCE. Only the official applications are accepted: nobody else can use Ferro's consent page.
  Claude and ChatGPT identify themselves with their public metadata document (`claude.ai/oauth/…`, `chatgpt.com/oauth/…`). Gemini requires registration (`/api/oauth/registra`):
  it stores nothing and recognises Google by the redirect address `…/user_bound_custom-mcp-<account>-ferroworkout_com`, to update if the domain changes.
  The refresh token changes on every use, except for Gemini: Google asks not to rotate it.
  Tokens are encrypted and wrap the person's own Firebase session: no admin key, `firestore.rules` always applies.
- **Grants** live in `users/{uid}.assistants.{id}` and are read again on every request: removing the field disconnects at once. Health data needs both Ferro's consent and the connection's own.
- **Tools** (`strumenti.js`): `get_*` and `search_*` read; `propose_*` only write to `users/{uid}.proposals`.
  The app validates everything again (`src/lib/assistant.ts`) and saves after confirmation (`src/components/assistant/`). Any new writing tool follows the same path.
- **Coach's program**: the assistant never edits it or writes to the sheet. A program from the assistant replaces the current one, kept in `previousProgram` and restored from Program.
- **Who can use it** (December 2026): Claude with custom connectors; ChatGPT, according to OpenAI, on Business, Enterprise and Edu plans; Gemini, according to Google,
  for people over 18, in the US and in English. Some accounts outside these limits already have the option.
- **Tests**: `src/lib/__tests__/mcp.test.ts` and `e2e/assistant.spec.ts` (emulators: `FERRO_MCP_EMULATOR=1`, ignored on Vercel).

## Firebase

The configuration is in `src/services/firebase.ts`; the API key comes from the `VITE_FIREBASE_API_KEY` variable
(on Vercel, in the `FIREBASE_API_KEY` GitHub Actions secret and in `.env.local` for development, see `.env.example`).
The key still ships inside the app: real protection comes from the key's restrictions in Google Cloud
(HTTP referrers and allowed APIs) and from the rules in `firestore.rules`.
After deploying to Vercel, add the domain under *Authentication → Settings → Authorized domains*.

The rules in `firestore.rules` (which include `users/{uid}/meals`) must be **republished by hand** after every change:
Firebase console → *Firestore → Rules* → paste the file → *Publish*. `firebase.json` is there for the
test emulators and there is no `.firebaserc`, so `firebase deploy` needs a project to be chosen first.

## Ferro Plus (trial features)

Accent colors and digit styles, sound packs, rep metronome, Do Not Disturb profiles (Android app only, Android 10+) and
advanced stats. They show only for accounts turned on by hand: no account is written in the code or in the builds.

- **Turn on an account**: Firebase console → *Firestore* → collection `plus`, document named after the account's UID (shown in
  *Authentication*), field `active` of type *boolean* = `true`. With `false`, or without the document, Plus is off.
- **Rules**: each user can read only their own document and no app can write it (`firestore.rules`, to be republished by hand).
- **Code**: `src/lib/plus.ts`, `src/services/plus.ts`, `src/hooks/usePlus.ts`; panel in `src/components/layout/PlusPanel.tsx`;
  Do Not Disturb in `src/services/dnd.ts` and `native/android/**/dnd`.
- It only gates the interface: the code is public, and anyone who modifies the app can turn it on on their own device.

## Tappable body map, calendar and plates

- **Body map** (`BodyPicker.tsx`, zones → muscles in `bodyToLibrary`): filters the library and the exercise swap. A tap just outside a muscle
  counts as the nearest one. The swap starts from the exercise's main muscle and adds the exercises that have a guide (`lib/swapByMuscle.ts`).
- **Calendar** (`TrainingCalendar.tsx`, `lib/trainingCalendar.ts`): in Progress, tapping a day opens its first session in the history.
- **Plates and warm-up** (`PlatesCard.tsx`, `lib/plates.ts`): only for barbell exercises with total loads (not "per side").
  They are suggestions: they never change the load, are not saved in the session, and the program's warm-up note comes first.
  Bar weight (per exercise) and gym plates stay on the device (`irontrack:bars`, `irontrack:plates`).

## Animations and haptics

- **Springs**: `src/lib/motion.ts` computes the springs (stiffness and damping, Material 3 Expressive values) and exposes them
  as `linear()` curves in `--spring-fast` and `--spring-normal`; fallbacks are in `src/index.css`. Position and size bounce,
  colours and opacity never do. From code use `animate`, `animateSpring`, `pop`; they honour reduced motion.
- **Large numbers** (`NumberStepper`): jumps count up to the value (`src/lib/countUp.ts`, 380 ms; the real value changes at
  once); at the limit the number gives under the finger and springs back.
- **Button press**: `installPress()` covers every `button`; do not add `active:scale-*`.
- **Haptics**: `haptic('…')` from `src/services/haptics.ts`; the patterns (duration and strength) are in `src/lib/haptics.ts`. The
  Android app plays them through `native/android/**/haptics`, the browser falls back to `navigator.vibrate` without strength.
  They need the `VIBRATE` permission, added by `scripts/patch-android.mjs`.
- **Back button** (Android app): every `Sheet` registers in `src/lib/backStack.ts`; with no panel open it goes back to the
  workout, then to the background (`src/services/appState.ts`).
- **Android start-up**: `native/android/**/look` keeps the splash screen until `appReady()` (3 s at most) and remembers the theme
  background for the next launch.
  If the phone is in another mode (light, with Ferro dark) `StartScreen` draws its own screen with Ferro's background right away.

## Android app

The same code as the website, packaged with Capacitor (`capacitor.config.json`, `scripts/patch-android.mjs`, native
code in `native/android`). It is not on Google Play: the APK is downloaded from the website, which always points to the latest Release
(`releases/latest/download/ferro-release.apk`).

- **New version**: update `version` in `package.json`, then run *Actions → Android → Run workflow* with the version
  (for example `v2.10.0`), or push a tag with that name. `.github/workflows/android.yml` creates the Release with the signed APK.
- **In-app notice**: on startup the Android app asks GitHub for the latest Release and, if it is newer, shows «Update»
  (`src/lib/appUpdate.ts`, `src/components/layout/UpdateBanner.tsx`). Test builds (`android-build` branch) do not check.
- **Signing**: without the `ANDROID_KEYSTORE_*` secrets the APK is signed with a debug key and does not install over the
  official version. Anyone publishing their own version must change `appId` and the name.

### Notification buttons and watch app

The workout in progress can be followed from the notification («Set done», «+30 s», «Skip») and from a Wear OS 3+ watch
(Pixel Watch, Galaxy Watch 4 and later). One rule: **the web page decides**, notification and watch send commands.

- `src/lib/workoutModel.ts`: the model the page sends (`workoutModel`) and the commands it receives (`applyCommands`).
- `native/android/shared/…/WorkoutModel.java`: the same logic in Java, for when the page is suspended or the app is closed.
  Both versions must give the same result: the same cases, `shared/src/test/resources/workout-cases.json`, check it
  in vitest and JUnit. If you change one version, add a case and change the other too.
- `native/android/app/…/workout/`: `WorkoutStore` (saved model and queue of commands the page has not confirmed yet),
  `WorkoutNotice` and `WorkoutActionReceiver` (notification), `WatchLink` and `WatchListener` (watch).
- `native/android/wear/`: the watch app, module `:wear` of the same project. It must have **the same package and signature**
  as the phone app, or the two cannot see each other. Data goes through the Google Play Services Data Layer
  (`/ferro/state`, `/ferro/cmds`, `/ferro/hr`), with no Ferro server.
- The watch heart rate is read only if chosen in the workout's heart rate panel, with consent to health data.
- Tests: «Test orologio» workflow (Wear OS emulator, screenshots in the artifacts). Vibration, heart rate, battery and
  Bluetooth pairing can only be tested on a real watch.
- `android.yml` puts the watch APK in the Artifacts (`ferro-wear-release.apk`) but not in Releases. Install it with
  `adb install` after turning on Wi-Fi debugging on the watch.

## Structure

```
src/
  components/   workout, program, nutrition, exercise, progress, layout, onboarding, ui
  hooks/        useAppData (data), useHealthSync, useSheetsSync, useLibrary, usePWA, useMediaQuery
  services/     firebase, googleSheets, googleHealth, healthConnect, openFoodFacts, normalize, localStore
  lib/          prescription, stats, csv, tcx, coachSheet, sheetWrite, measuresSheet, healthMath,
                nutrition, healthNutrition, offMap, theme (with tests in __tests__)
  data/         starter program
scripts/        update-exercises, patch-android, make-icons, check-contrast
site/           landing page (site root) and its translations, privacy policy, images and fonts
.github/        Android workflow (APK/AAB)
public/icons/   icons and manifest per theme
```
