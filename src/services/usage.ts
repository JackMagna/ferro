/**
 * Invio del conteggio anonimo delle aperture (logica in src/lib/usage.ts) a /api/conta.
 * Lo stato si salva prima di inviare e si rimette com'era se l'invio fallisce: così due schede o una pagina
 * ricaricata non contano due volte, e senza rete si ritenta più tardi.
 */
import { NOTICE_KEY, noticeAllows, planUsage, romeDay, STATE_KEY, usageEnabled, type NoticeState, type UsageState } from '../lib/usage';
import { readJSON, removeKey, writeJSON } from '../lib/storage';
import { authLog, storedUserCheck } from '../lib/authProbe';
import { platform } from './errorReports';

/** Nell'app Android la pagina è https://localhost: serve l'indirizzo completo del sito. */
const NATIVE_URL = 'https://ferroworkout.com/api/conta';

/** Se il contatore non risponde (non la rete assente) si aspetta un'ora prima di riprovare. */
const PAUSE_MS = 60 * 60 * 1000;
let pausedUntil = 0;

/** La pagina si sta chiudendo: l'invio finisce comunque (keepalive), anche se qui risulta interrotto. */
let leaving = false;

let sending = false;
let installed = false;

/** Mai in sviluppo, nei test (VITE_NO_USAGE nelle prove su GitHub), o se il browser chiede di non essere tracciato. */
function allowed(): boolean {
  if (import.meta.env.DEV || import.meta.env.VITE_FIREBASE_EMULATOR === '1' || import.meta.env.VITE_NO_USAGE === '1') return false;
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  if (nav.webdriver || nav.globalPrivacyControl || nav.doNotTrack === '1') return false;
  return usageEnabled();
}

/** Conta l'apertura di oggi, se non è già contata. Non lancia mai. */
export async function sendUsage(now = new Date()): Promise<void> {
  if (sending || now.getTime() < pausedUntil) return;
  sending = true;
  try {
    // una scheda alla volta; dove i blocchi non ci sono si invia lo stesso
    if (navigator.locks) await navigator.locks.request('ferro-usage', { ifAvailable: true }, (lock) => (lock ? count(now) : undefined));
    else await count(now);
  } catch {
    /* mai un errore dal conteggio */
  } finally {
    sending = false;
  }
}

async function count(now: Date): Promise<void> {
  if (!allowed()) return;
  const notice = readJSON<NoticeState | null>(NOTICE_KEY, null);
  if (!noticeAllows(notice, romeDay(now))) return;
  const device = platform();
  const before = readJSON<UsageState | null>(STATE_KEY, null);
  const plan = planUsage(before, device, now, notice !== 'nuovo');
  if (!plan || !writeJSON(STATE_KEY, plan.state)) return;
  const undo = () => (before ? writeJSON(STATE_KEY, before) : removeKey(STATE_KEY));
  try {
    const res = await fetch(device === 'android-app' ? NATIVE_URL : '/api/conta', {
      method: 'POST',
      // text/plain: richiesta CORS semplice, senza preflight
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(plan.event),
      credentials: 'omit',
      keepalive: true,
      // mai l'indirizzo completo della pagina (può contenere l'id del foglio)
      referrerPolicy: 'origin'
    });
    if (res.ok) return;
    pausedUntil = now.getTime() + PAUSE_MS;
    undo();
  } catch {
    if (!leaving) undo(); // rete assente: si ritenta
  }
}

/** Al primo avvio con i conteggi: chi ha già usato Ferro su questo dispositivo va avvisato prima. */
async function prepareNotice() {
  // si legge subito, prima che l'app scriva le sue chiavi
  const used = readJSON<unknown>('irontrack:guest', null) !== null || readJSON<unknown>('irontrack_initialized', null) !== null || authLog().length > 0;
  if (readJSON<NoticeState | null>(NOTICE_KEY, null)) return;
  const known = used || (await storedUserCheck) === true;
  writeJSON(NOTICE_KEY, known ? 'da-avvisare' : 'nuovo');
}
let ready: Promise<void> = Promise.resolve();

/** L'avviso va mostrato? Da quando si vede si conta dal giorno dopo, se nel frattempo non si spegne. */
export async function usageNoticeDue(): Promise<boolean> {
  await ready;
  return allowed() && readJSON<NoticeState | null>(NOTICE_KEY, null) === 'da-avvisare';
}
export function usageNoticeSeen() {
  writeJSON(NOTICE_KEY, romeDay(new Date()));
}

/** Da chiamare una volta all'avvio (main.tsx). La PWA può restare aperta per giorni: si ricontrolla quando torna davanti. */
export function installUsageCount() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('pagehide', () => { leaving = true; });
  window.addEventListener('pageshow', () => { leaving = false; });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void sendUsage();
  });
  window.addEventListener('online', () => void sendUsage());
  ready = prepareNotice();
  void ready.then(() => {
    if (document.visibilityState !== 'hidden') return sendUsage();
  });
}
