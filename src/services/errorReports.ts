/**
 * Invio delle segnalazioni anonime degli errori (logica in src/lib/errorReport.ts).
 *
 * - Raccoglie gli errori non gestiti (window.onerror, promesse rifiutate), quelli che fanno scattare l'ErrorBoundary
 *   e, nell'app Android, l'ultimo arresto anomalo del codice nativo (plugin FerroCrash).
 * - Li salva sempre nel registro locale (Account e dati → Segnalazioni di errore → Copia).
 * - Se l'utente ha un account e non ha spento l'invio, li manda a Firestore in `errorReports/{id}`, senza uid:
 *   un documento per errore, versione, piattaforma e mese, con un contatore. Le regole permettono solo di crearlo
 *   o di aumentare il contatore di 1; nessuno, nemmeno chi scrive, può leggerli dall'app (li legge Giacomo dalla console).
 * - Nessun servizio esterno a pagamento: resta tutto nel piano gratuito di Firebase (Spark).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  DAILY_LIMIT,
  allowSend,
  buildReport,
  detectPlatform,
  expiryFor,
  fingerprint,
  isNoise,
  logLocally,
  reportId,
  reportsEnabled,
  type ErrorInput,
  type ErrorReport,
  type SendState
} from '../lib/errorReport';
import { readJSON, writeJSON } from '../lib/storage';

const STATE_KEY = 'irontrack:error-sent';
const PENDING_KEY = 'irontrack:error-pending';

/** Versione dell'app: tag della Release nell'APK, versione del pacchetto e commit sul sito. */
export function appRelease(): string {
  const tag = import.meta.env.VITE_APP_VERSION;
  if (tag) return tag;
  const pkg = typeof __APP_RELEASE__ === 'string' ? __APP_RELEASE__ : 'dev';
  const build = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__.split(' ')[0] : '';
  return build ? `${pkg} ${build}` : pkg;
}

/** Piattaforma di questo dispositivo (usata anche da services/usage.ts). */
export function platform() {
  let native = false;
  let standalone = false;
  try {
    native = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    /* Capacitor non disponibile */
  }
  try {
    standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    /* matchMedia non disponibile */
  }
  return detectPlatform(navigator.userAgent, native, standalone);
}

const today = () => new Date().toISOString().slice(0, 10);

let sending = false;
let installed = false;

/** Segnala un errore. Non lancia mai: un errore nella segnalazione non deve crearne un altro. */
export function reportError(err: unknown, kind: ErrorInput['kind'] = 'error') {
  try {
    const input = toInput(err, kind);
    if (!input || isNoise(input)) return;
    const report = buildReport(input, appRelease(), platform());
    logLocally(report);
    if (!reportsEnabled()) return;
    const pending = readJSON<ErrorReport[]>(PENDING_KEY, []);
    if (pending.some((p) => fingerprint(p) === fingerprint(report))) return;
    writeJSON(PENDING_KEY, [...pending, report].slice(-DAILY_LIMIT));
    void flush();
  } catch {
    /* mai un errore dalla segnalazione */
  }
}

function toInput(err: unknown, kind: ErrorInput['kind']): ErrorInput | null {
  if (err instanceof Error) return { kind, name: err.name, message: err.message || '', stack: err.stack };
  if (typeof err === 'string') return { kind, message: err };
  if (err && typeof err === 'object' && 'message' in err) return { kind, message: String((err as { message: unknown }).message) };
  if (err === undefined || err === null) return null;
  return { kind, message: String(err).slice(0, 200) };
}

/** Manda le segnalazioni in attesa, se c'è un account. Le altre restano in attesa del prossimo accesso. */
export async function flush(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    const pending = readJSON<ErrorReport[]>(PENDING_KEY, []);
    // in sviluppo (bun run dev) restano solo nel registro locale; nei test con gli emulatori si inviano
    if (!pending.length || !reportsEnabled() || (import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR !== '1')) return;
    const [{ auth, db }, fs] = await Promise.all([import('./firebase'), import('firebase/firestore')]);
    if (!auth.currentUser) return;
    let state = readJSON<SendState>(STATE_KEY, { day: '', sent: [] });
    const month = today().slice(0, 7);
    for (const report of pending) {
      const next = allowSend(state, fingerprint(report), today());
      if (!next) continue;
      state = next;
      writeJSON(STATE_KEY, state);
      // nessun await: con la rete assente la scrittura resta in coda nella cache di Firestore
      void fs
        .setDoc(
          fs.doc(db, 'errorReports', reportId(report, month)),
          { ...report, count: fs.increment(1), lastAt: fs.serverTimestamp(), expireAt: fs.Timestamp.fromDate(expiryFor(month)) },
          { merge: true }
        )
        .catch(() => undefined);
    }
    writeJSON(PENDING_KEY, []);
  } catch {
    /* si riprova al prossimo errore o al prossimo accesso */
  } finally {
    sending = false;
  }
}

interface FerroCrashPlugin {
  /** ultimo arresto anomalo del codice nativo (poi lo cancella); null se non ce n'è */
  take(): Promise<{ crash: { name: string; message: string; stack: string } | null }>;
}
const crashPlugin = registerPlugin<FerroCrashPlugin>('FerroCrash');

async function takeNativeCrash() {
  try {
    if (!Capacitor.isPluginAvailable('FerroCrash')) return;
    const { crash } = await crashPlugin.take();
    if (crash) reportError(Object.assign(new Error(crash.message), { name: crash.name, stack: crash.stack }), 'native');
  } catch {
    /* plugin assente nelle versioni vecchie */
  }
}

/** Da chiamare una volta all'avvio (main.tsx). */
export function installErrorReporting() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    // errori di caricamento di immagini e script: non sono errori dell'app
    if (!(e instanceof ErrorEvent)) return;
    reportError(e.error ?? e.message, 'error');
  });
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'));
  void takeNativeCrash();
  // dopo l'accesso si mandano quelle rimaste in attesa
  void import('./firebase')
    .then(({ watchAuth }) => watchAuth((user) => { if (user) void flush(); }))
    .catch(() => undefined);
}
