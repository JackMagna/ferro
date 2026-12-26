import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WorkoutCommand, WorkoutModel } from '../lib/workoutModel';

/** Plugin nativo scritto in native/android (FerroWorkoutPlugin.java), presente solo nell'app Android. */
interface NoticeStatus { granted: boolean; exact: boolean }
/** Battito letto dall'orologio: totali di tutto l'allenamento, così un messaggio perso non conta. */
export interface WatchBeat { run: string; bpm: number; sum: number; count: number; max: number }
interface Remote { commands: WorkoutCommand[]; hr?: WatchBeat }
interface FerroWorkoutPlugin {
  pending(): Promise<Remote>;
  watchStatus(): Promise<{ installed: boolean }>;
  addListener(event: 'remote', cb: () => void): Promise<PluginListenerHandle>;
  show(state: WorkoutModel): Promise<void>;
  clear(): Promise<void>;
  status(): Promise<NoticeStatus>;
  requestNotifications(): Promise<NoticeStatus>;
  openExactAlarmSettings(): Promise<void>;
}

const plugin = registerPlugin<FerroWorkoutPlugin>('FerroWorkout');

export function workoutNoticeAvailable(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FerroWorkout');
  } catch {
    return false;
  }
}

/** Richiesta del permesso, una volta per avvio: chi legge lo stato aspetta la risposta. */
let asking: Promise<unknown> | null = null;

/** Chiede il permesso delle notifiche (solo la prima volta): da chiamare al tocco di «Completa serie». */
export function askWorkoutNotice() {
  if (workoutNoticeAvailable()) asking ??= plugin.requestNotifications().catch(() => undefined);
}

let last = '';

/** Mostra o aggiorna la notifica dell'allenamento e l'orologio. Un modello uguale all'ultimo (es. cambia solo il battito) non si rimanda. */
export async function showWorkoutNotice(state: WorkoutModel): Promise<void> {
  if (!workoutNoticeAvailable()) return;
  const json = JSON.stringify(state);
  if (json === last) return;
  last = json;
  try {
    // il permesso si chiede solo ad allenamento iniziato, non aprendo l'app
    if (state.started) askWorkoutNotice();
    await asking;
    await plugin.show(state);
  } catch (err) {
    last = '';
    console.warn('Notifica allenamento non aggiornata', err);
  }
}

/** Comandi dalla notifica e dall'orologio non ancora confermati, e l'ultimo battito dell'orologio. */
export async function pendingRemote(): Promise<Remote> {
  if (!workoutNoticeAvailable()) return { commands: [] };
  return plugin.pending().catch(() => ({ commands: [] }));
}

/** Un orologio associato ha l'app di Ferro? (vedi services/watch.ts) */
export async function watchStatus(): Promise<{ installed: boolean }> {
  return workoutNoticeAvailable() ? plugin.watchStatus() : { installed: false };
}

/** Avvisa quando arriva un comando o un battito; restituisce la funzione per smettere. */
export function onWorkoutRemote(cb: () => void): () => void {
  if (!workoutNoticeAvailable()) return () => undefined;
  const handle = plugin.addListener('remote', cb);
  return () => { void handle.then((h) => h.remove()).catch(() => undefined); };
}

export async function clearWorkoutNotice(): Promise<void> {
  if (!workoutNoticeAvailable()) return;
  last = '';
  await plugin.clear().catch(() => undefined);
}

/** Permesso delle notifiche e degli allarmi puntuali (null fuori dall'app Android). */
export async function workoutNoticeStatus(): Promise<NoticeStatus | null> {
  if (!workoutNoticeAvailable()) return null;
  await asking;
  return plugin.status().catch(() => null);
}

export async function openExactAlarmSettings(): Promise<void> {
  if (workoutNoticeAvailable()) await plugin.openExactAlarmSettings().catch(() => undefined);
}
