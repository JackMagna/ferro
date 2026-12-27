/**
 * Numeri fatti di caselle (tema Caselle): disegno delle cifre e abbinamento tra le caselle di un numero e del successivo.
 * Solo calcoli: il disegno sullo schermo è in components/workout/cellDisplay.ts.
 */
export const ROWS = 9;
/** Colonne minime del riquadro */
export const MIN_COLS = 21;
const GLYPH_ROWS = 7;

/** Cifre di Ferro, 4×7 caselle, riga per riga */
const WIDE: Record<string, string> = {
  0: '.11.1..11..11..11..11..1.11.',
  1: '..1..11...1...1...1...1..111',
  2: '.11.1..1...1..1..1..1...1111',
  3: '111....1...1.11....1...1111.',
  4: '1..11..11..11111...1...1...1',
  5: '11111...1...111....1...1111.',
  6: '.11.1...1...111.1..11..1.11.',
  7: '1111...1..1...1..1...1...1..',
  8: '.11.1..11..1.11.1..11..1.11.',
  9: '.11.1..11..1.111...1...1.11.',
  ',': '.....11',
  ':': '..1.1..',
  '-': '............1111............'
};
/** Le stesse, larghe 3 caselle: per i numeri lunghi (102,25 oppure 100:00) */
const NARROW: Record<string, string> = {
  0: '1111.11.11.11.11.1111',
  1: '.1.11..1..1..1..1.111',
  2: '111..1..11111..1..111',
  3: '111..1..1111..1..1111',
  4: '1.11.11.1111..1..1..1',
  5: '1111..1..111..1..1111',
  6: '1111..1..1111.11.1111',
  7: '111..1..1..1..1..1..1',
  8: '1111.11.11111.11.1111',
  9: '1111.11.1111..1..1111',
  ',': '.....11',
  ':': '..1.1..',
  '-': '.........111.........'
};

const widthIn = (font: Record<string, string>, text: string) =>
  [...text].reduce((w, c) => w + (font[c]?.length ?? 0) / GLYPH_ROWS + 1, -1);

export interface Cell { x: number; y: number }

/** Caselle accese per scrivere `text` al centro di una griglia larga `cols`. I caratteri senza disegno si saltano. */
export function cellsFor(text: string, cols: number = MIN_COLS): Cell[] {
  const chars = [...text].filter((c) => WIDE[c]).join('');
  const font = widthIn(WIDE, chars) <= cols ? WIDE : NARROW;
  let left = Math.floor((cols - widthIn(font, chars)) / 2);
  const out: Cell[] = [];
  for (const c of chars) {
    const width = font[c].length / GLYPH_ROWS;
    [...font[c]].forEach((bit, i) => {
      if (bit === '1') out.push({ x: left + (i % width), y: 1 + Math.floor(i / width) });
    });
    left += width + 1;
  }
  return out;
}

/** Oltre questa distanza conviene spegnere una casella e accenderne un'altra */
const SKIP_COST = 3.2;

/**
 * Abbina le caselle di una riga (posizioni in ordine) a quelle nuove, senza che si incrocino mai:
 * coppie [indice prima, indice dopo]; chi resta fuori si spegne o si accende sul posto.
 */
export function pairRow(before: readonly number[], after: readonly number[]): [number, number][] {
  const n = before.length;
  const m = after.length;
  const cost = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      cost[i][j] = !i || !j
        ? (i + j) * SKIP_COST
        : Math.min(cost[i - 1][j] + SKIP_COST, cost[i][j - 1] + SKIP_COST, cost[i - 1][j - 1] + Math.abs(before[i - 1] - after[j - 1]));
    }
  }
  const pairs: [number, number][] = [];
  let i = n;
  let j = m;
  while (i && j) {
    if (cost[i][j] === cost[i - 1][j - 1] + Math.abs(before[i - 1] - after[j - 1])) pairs.push([--i, --j]);
    else if (cost[i][j] === cost[i - 1][j] + SKIP_COST) i--;
    else j--;
  }
  return pairs.reverse();
}

/** Numero da mostrare nel riquadro: al massimo due decimali, con la virgola. */
export const cellNumber = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
export const cellClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
