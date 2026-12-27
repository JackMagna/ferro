import { Capacitor, registerPlugin } from '@capacitor/core';
import { hapticDuration, hapticSteps, isAlert, isLight, webPattern, type HapticName } from '../lib/haptics';
import { getFeedback } from '../lib/sound';

/** Plugin nativo scritto in native/android (haptics/FerroHapticsPlugin.java), presente solo nell'app Android. */
interface FerroHapticsPlugin {
  play(o: { timings: number[]; amplitudes: number[]; alert: boolean }): Promise<void>;
}
const plugin = registerPlugin<FerroHapticsPlugin>('FerroHaptics');

let native: boolean | null = null;
function hasNative(): boolean {
  try {
    native ??= Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FerroHaptics');
  } catch {
    native = false;
  }
  return native;
}

/** Su iPhone (Safari) la vibrazione dal web non c'è. */
export const canVibrate = () => hasNative() || (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function');

/** Fine della vibrazione importante in corso (ms) */
let busyUntil = 0;

/** Vibra, se l'utente non l'ha spento in Aspetto. `level` 0-1: vedi hapticSteps. */
export function haptic(name: HapticName, level = 0) {
  if (!getFeedback().vibration) return;
  const now = Date.now();
  if (isLight(name) && now < busyUntil) return;
  const steps = hapticSteps(name, level);
  if (!isLight(name)) busyUntil = now + hapticDuration(steps);
  if (hasNative()) {
    void plugin.play({ timings: steps.map(([ms]) => ms), amplitudes: steps.map(([, a]) => a), alert: isAlert(name) }).catch(() => undefined);
    return;
  }
  try {
    navigator.vibrate?.(webPattern(steps));
  } catch {
    /* vibrazione non supportata */
  }
}
