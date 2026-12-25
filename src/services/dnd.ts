import { Capacitor, registerPlugin } from '@capacitor/core';
import { dndTarget, getDnd, subscribeDnd, type DndProfile, type DndProfileId, type DndState } from '../lib/dnd';
import { isPlus, subscribePlus } from '../lib/plus';
import { readJSON, writeJSON } from '../lib/storage';
import { t } from '../lib/i18n';

/** Plugin nativo scritto in native/android (dnd/FerroDndPlugin.java), presente solo nell'app Android. */
export interface DndStatus {
  /** Android 10 o più recente */
  supported: boolean;
  /** l'utente ha dato a Ferro l'accesso al Non disturbare */
  granted: boolean;
}
interface FerroDndPlugin {
  status(): Promise<DndStatus>;
  openAccessSettings(): Promise<void>;
  start(o: { profile: DndProfileId; name: string; until: number } & DndProfile): Promise<void>;
  stop(): Promise<void>;
}
const plugin = registerPlugin<FerroDndPlugin>('FerroDnd');

export function dndAvailable(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FerroDnd');
  } catch {
    return false;
  }
}

export const dndStatus = async (): Promise<DndStatus | null> => (dndAvailable() ? plugin.status().catch(() => null) : null);
export const openDndAccess = async () => {
  if (dndAvailable()) await plugin.openAccessSettings().catch(() => undefined);
};

const LESSON_KEY = 'irontrack:dnd-lesson';
const NAMES: Record<DndProfileId, string> = { pesi: t('Ferro · Pesi'), cardio: t('Ferro · Corsa e cardio'), lezioni: t('Ferro · Lezioni') };

const state: DndState = { workout: null, lessonUntil: readJSON<number>(LESSON_KEY, 0) || 0 };
const listeners = new Set<() => void>();
export const lessonDndUntil = () => state.lessonUntil;
export const subscribeLessonDnd = (cb: () => void) => {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
};

/** Ultima richiesta mandata al telefono: si parla con Android solo quando qualcosa cambia. */
let sent: string | null = null;
let queue: Promise<unknown> = Promise.resolve();
let watching = false;

function sync() {
  if (!dndAvailable()) return;
  if (!watching) {
    watching = true;
    subscribeDnd(sync);
    subscribePlus(sync);
  }
  const prefs = getDnd();
  const target = dndTarget(state, isPlus() && prefs.enabled, Date.now());
  const request = target ? { ...target, name: NAMES[target.profile], ...prefs.profiles[target.profile] } : null;
  const key = JSON.stringify(request);
  if (key === sent) return;
  sent = key;
  // una richiesta alla volta, nell'ordine in cui sono nate
  queue = queue
    .then(() => (request ? plugin.start(request) : plugin.stop()))
    .catch((err) => {
      console.warn('Non disturbare non aggiornato', err);
      if (sent === key) sent = null; // si ritenta al prossimo cambio
    });
}

/** Allenamento in corso (dalla prima serie a Concludi), oppure null. */
export function setWorkoutDnd(workout: DndState['workout']) {
  state.workout = workout;
  sync();
}

/** Non disturbare per la lezione di adesso, fino alla sua fine; 0 = spento. */
export function setLessonDnd(until: number) {
  state.lessonUntil = until;
  writeJSON(LESSON_KEY, until);
  listeners.forEach((l) => l());
  sync();
}

/** Dopo aver dato il permesso nelle impostazioni di Android: riprova con quello che dovrebbe essere acceso. */
export function retryDnd() {
  sent = null;
  sync();
}
