/** Un numero da mostrare mentre si conta, `at` millisecondi dopo il tocco */
export interface CountFrame { at: number; value: number }

const TOTAL_MS = 380;
const MAX_FRAMES = 10;
const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Numeri intermedi da `from` a `to`, sempre a passi interi di `step`, prima veloci e poi più lenti.
 * Vuoto quando basta un passo: lì la cifra scorre e non serve contare.
 */
export function countFrames(from: number, to: number, step: number): CountFrame[] {
  const total = Math.ceil(Math.abs(to - from) / step - 1e-6);
  if (!Number.isFinite(total) || total < 2) return [];
  const n = Math.min(MAX_FRAMES, total);
  const dir = Math.sign(to - from);
  return Array.from({ length: n }, (_, i) => {
    const p = i / (n - 1);
    const passed = Math.max(1, Math.round((total * (i + 1)) / n));
    return { at: Math.round(TOTAL_MS * (1 - Math.sqrt(1 - p))), value: i === n - 1 ? to : round(from + dir * step * passed) };
  });
}
