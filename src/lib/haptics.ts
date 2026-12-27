/**
 * Disegno delle vibrazioni: ogni gesto ha un colpo suo, breve e con una forza precisa.
 * L'app Android le esegue con la forza indicata (native/android/.../haptics), il browser solo con le durate.
 * Un passo è [durata in ms, forza 0-255]; forza 0 = pausa.
 */
export type HapticStep = readonly [ms: number, amplitude: number];
export type HapticName =
  | 'tick' | 'step' | 'limit' | 'on' | 'off' | 'setDone' | 'record' | 'countdown'
  | 'restOver' | 'phaseWork' | 'phaseRest' | 'blockOver' | 'beat' | 'badge';

const FIXED: Record<Exclude<HapticName, 'tick' | 'step' | 'countdown'>, readonly HapticStep[]> = {
  // oltre il minimo: due colpi sordi, «di qui non si passa»
  limit: [[28, 130], [55, 0], [28, 130]],
  on: [[10, 90], [40, 0], [16, 200]],
  off: [[14, 110]],
  // tre colpi che crescono: la serie è scritta
  setDone: [[14, 150], [22, 0], [20, 205], [28, 0], [34, 255]],
  // l'unico momento «espressivo»: la serie, poi due colpi pieni
  record: [[14, 150], [22, 0], [20, 205], [28, 0], [34, 255], [90, 0], [50, 255], [60, 0], [90, 255]],
  restOver: [[300, 255], [150, 0], [300, 255]],
  phaseWork: [[200, 255], [100, 0], [200, 255]],
  phaseRest: [[200, 180]],
  blockOver: [[300, 255], [150, 0], [300, 255], [150, 0], [300, 255]],
  beat: [[20, 150]],
  badge: [[30, 160], [60, 0], [30, 200], [60, 0], [80, 255]]
};

/** Passi di una vibrazione. `level` (0-1) rende più forti gli scatti ripetuti e gli ultimi secondi del recupero. */
export function hapticSteps(name: HapticName, level = 0): readonly HapticStep[] {
  const l = Math.min(1, Math.max(0, level));
  if (name === 'tick') return [[Math.round(8 + 6 * l), Math.round(84 + 130 * l)]];
  // passi a ripetizione: più sono ravvicinati più il colpo è corto e netto, se no si impastano
  if (name === 'step') return [[Math.round(8 - 5 * l), Math.round(110 + 145 * l)]];
  if (name === 'countdown') return [[Math.round(12 + 8 * l), Math.round(110 + 110 * l)]];
  return FIXED[name];
}

/** Uno scatto cortissimo per ogni numero di un conteggio (`at` = ms dal tocco); l'arrivo si sente un po' di più. */
export function countSteps(at: readonly number[]): HapticStep[] {
  const steps: HapticStep[] = [];
  let end = 0;
  at.forEach((t, i) => {
    if (i) steps.push([Math.max(1, t - end), 0]);
    const ms = i === at.length - 1 ? 8 : 3;
    steps.push([ms, 200]);
    end = Math.max(t, i ? end + 1 : 0) + ms;
  });
  return steps;
}

export const hapticDuration = (steps: readonly HapticStep[]) => steps.reduce((t, [ms]) => t + ms, 0);

/** Per navigator.vibrate: durate alternate acceso/spento (i passi sono già alternati). */
export const webPattern = (steps: readonly HapticStep[]) => steps.map(([ms]) => ms);

/** Le vibrazioni che devono farsi sentire anche con il telefono in tasca o sulla panca. */
export const isAlert = (name: HapticName) => name === 'restOver' || name === 'phaseWork' || name === 'phaseRest' || name === 'blockOver';
/** Scatti leggeri: non devono interrompere una vibrazione più importante ancora in corso. */
export const isLight = (name: HapticName) => name === 'tick' || name === 'step' || name === 'countdown' || name === 'on' || name === 'off' || name === 'beat';
