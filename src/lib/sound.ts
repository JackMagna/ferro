/** Segnali sonori brevi con Web Audio (nessun file da scaricare) e vibrazione, entrambi disattivabili. */
import { readJSON, writeJSON } from './storage';
import { isPlus } from './plus';
import { notesOf, type Cue, type Note, type SoundPack } from './soundPacks';

export interface FeedbackPrefs {
  sound: boolean;
  vibration: boolean;
  /** iPhone e browser: segnale di fine recupero anche a schermo bloccato (lib/lockAlarm.ts) */
  lockAlarm: boolean;
  /** raccolta di suoni (Ferro Plus): senza Plus vale sempre quella classica */
  pack: SoundPack;
}
const FEEDBACK_KEY = 'irontrack:feedback';
const feedbackListeners = new Set<() => void>();
let prefs: FeedbackPrefs = { sound: true, vibration: true, lockAlarm: false, pack: 'classico', ...readJSON<Partial<FeedbackPrefs>>(FEEDBACK_KEY, {}) };
export const getFeedback = () => prefs;
export const subscribeFeedback = (cb: () => void) => {
  feedbackListeners.add(cb);
  return () => { feedbackListeners.delete(cb); };
};
export function setFeedback(patch: Partial<FeedbackPrefs>) {
  prefs = { ...prefs, ...patch };
  writeJSON(FEEDBACK_KEY, prefs);
  feedbackListeners.forEach((l) => l());
}
/** La vibrazione dal web esiste solo su Android (Chrome e simili); su iPhone Safari non c'è. */
export const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

/** Suona una nota fra `n.at` secondi. Non guarda le preferenze: chi la chiama decide se si può suonare. */
function play(n: Note) {
  const c = context();
  if (!c) return;
  const osc = c.createOscillator();
  const gain = c.createGain();
  const start = c.currentTime + n.at;
  osc.type = n.type ?? 'sine';
  osc.frequency.setValueAtTime(n.freq, start);
  gain.gain.setValueAtTime(n.volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + n.duration);
  osc.connect(gain).connect(c.destination);
  osc.start(start);
  osc.stop(start + n.duration);
}

/** Raccolta in uso: quella scelta con Plus, altrimenti la classica. */
export const currentPack = (): SoundPack => (isPlus() ? prefs.pack : 'classico');
const cue = (name: Cue) => {
  if (prefs.sound) notesOf(currentPack(), name).forEach(play);
};

/** Battito del metronomo fra `delay` secondi: acuto all'inizio della ripetizione, poi via via più basso. */
export const metronomeBeat = (kind: 'inizio' | 'fase' | 'conta', delay = 0) =>
  play({ freq: kind === 'inizio' ? 1320 : kind === 'fase' ? 990 : 660, at: delay, duration: kind === 'conta' ? 0.05 : 0.09, volume: kind === 'conta' ? 0.12 : 0.25, type: 'triangle' });

/** Fa sentire una raccolta, per sceglierla. */
export const previewPack = (pack: SoundPack) => {
  notesOf(pack, 'setDone').forEach(play);
  notesOf(pack, 'restOver').forEach((n) => play({ ...n, at: n.at + 0.5 }));
};

/** Da chiamare dopo un tocco: sblocca l'audio su iOS */
export function unlockAudio() {
  context();
}

export const sound = {
  tick: () => cue('tick'),
  setDone: () => cue('setDone'),
  restOver: () => cue('restOver'),
  badge: () => cue('badge')
};

export function vibrate(pattern: number | number[]) {
  if (!prefs.vibration) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* vibrazione non supportata */
  }
}
