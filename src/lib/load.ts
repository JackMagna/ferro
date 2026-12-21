import { t } from './i18n';

/**
 * Carichi scritti nella scheda: dal coach («3x10 40 kg», «60/65/70 kg», «manubri da 12», «trazioni +10 kg»,
 * «a corpo libero», «100 lb») e dall'atleta dopo la serie («75. 7-6», «40/42,5», «16/18 all. 11-9»).
 * Il testo arriva già in maiuscolo da parsePrescription; athleteLoads accetta testo qualsiasi.
 */

export interface LoadSpec {
  /** carico per serie in kg; uno solo vale per tutte le serie */
  kg?: number[];
  /** forbice «20-24 kg»: kg = [20], kgMax = 24 */
  kgMax?: number;
  /** «+2,5 kg», «aumenta di 5 kg», «scala 5 kg»: rispetto all'ultima volta (senza storico: zavorra) */
  addKg?: number;
  /** «a corpo libero», «peso corporeo», «BW»: nessun carico */
  bodyweight?: boolean;
  /** «10 kg per lato», «manubri da 12»: il numero è per lato o per manubrio */
  perSide?: boolean;
  /** il coach ha scritto in libbre: kg già convertiti */
  fromLb?: boolean;
  /** «piastra 7», «livello 8», «foro 5»: posizione della macchina, non un carico */
  machine?: number;
}

const N = String.raw`\d+(?:[.,]\d+)?`;
const UNIT = String.raw`(?:KG|KILI|KILO|CHILI|CHILO|LBS?|LIBBRE|POUNDS?)\.?(?![A-Z])`;
const LIST = `${N}(?:\\s*[/\\-–]\\s*${N})*`;
const PER_SIDE = String.raw`\s*(?:PER\s*LATO|X\s*LATO|A\s*LATO|PER\s*(?:MANUBRIO|BRACCIO|GAMBA|MANO|PARTE)|A\s*MANUBRIO|CAD(?:AUNO|UNO|\.)?(?![A-Z])|EACH|PER\s*SIDE)`;

const num = (s: string) => Number(s.replace(',', '.'));
const LB = 0.45359237;
/** libbre → kg, a 0,5 kg */
const lbToKg = (n: number) => Math.round(n * LB * 2) / 2;
const isLb = (unit: string | undefined) => !!unit && /^(?:LB|LIBBRE|POUND)/.test(unit);

function toKg(list: string, unit?: string): { kg: number[]; kgMax?: number } {
  const lb = isLb(unit);
  const values = list.split(/\s*[/\-–]\s*/).map(num).map((n) => (lb ? lbToKg(n) : n));
  // «20-24 kg» con il trattino e due numeri in salita è una forbice; «60/65 kg» o «60-65-70 kg» sono le serie
  if (values.length === 2 && /[-–]/.test(list) && values[1] > values[0]) return { kg: [values[0]], kgMax: values[1] };
  return { kg: values };
}

/**
 * Toglie dal testo (maiuscolo) le indicazioni di carico e le restituisce a parte,
 * così i numeri che restano sono solo serie e ripetizioni.
 */
export function extractLoad(text: string): { rest: string; load?: LoadSpec } {
  const load: LoadSpec = {};
  // «60KG/65KG/70KG» → «60/65/70KG»
  let s = text.replace(new RegExp(`(\\d)\\s*${UNIT}\\s*([/\\-–])\\s*(?=\\d)`, 'g'), '$1$2');
  const cut = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (m) { fn(m); s = s.replace(m[0], ' '); return true; }
    return false;
  };
  const sideAfter = (m: RegExpMatchArray, group: number) => { if (m[group]) load.perSide = true; };

  // posizione della macchina: non sono chili e non sono ripetizioni
  cut(/(?:PIASTR[AE]|LIV(?:ELLO)?|TACCA|FORO|PIN|BLOCCHETT[OI]|POSIZIONE|POS)\.?\s*(\d+)(?![.,]?\d)/, (m) => { load.machine = Number(m[1]); });
  // corpo libero
  if (cut(/(?:A\s*)?CORPO\s*LIBERO|PESO\s*(?:DEL\s*)?CORPOREO|BODY\s*WEIGHT|(?<![A-Z])(?:BW|C\.\s*L\.|P\.\s*C\.)(?![A-Z])|SENZA\s*(?:PESO|CARICO|SOVRACCARICO)/, () => {})) load.bodyweight = true;
  // zavorra: «zavorra 10», «trazioni +10 kg», «+ 5kg»
  cut(new RegExp(`(?:ZAVORRA(?:T[OAEI])?|ZAV\\.)\\s*(?:DI\\s*|DA\\s*|CON\\s*)?\\+?\\s*(${N})\\s*(${UNIT})?`), (m) => {
    load.kg = [isLb(m[2]) ? lbToKg(num(m[1])) : num(m[1])];
    load.bodyweight = true;
  });
  // variazione rispetto all'ultima volta: «aumenta di 2,5 kg», «+2,5 kg», «+2,5», «scala 5 kg»
  cut(new RegExp(`(?:AUMENT[A-Z]*|SALI|SALIRE|AGGIUNGI)\\s*(?:(?:IL\\s*)?(?:PESO|CARICO)\\s*)?(?:DI\\s*)?\\+?\\s*(${N})\\s*(${UNIT})`), (m) => {
    load.addKg = isLb(m[2]) ? lbToKg(num(m[1])) : num(m[1]);
  }) ||
    cut(new RegExp(`(?:SCAL[A-Z]*|CAL[AO](?![A-Z])|DIMINUISC[A-Z]*|TOGLI|SCENDI)\\s*(?:(?:IL\\s*)?(?:PESO|CARICO)\\s*)?(?:DI\\s*)?-?\\s*(${N})\\s*(${UNIT})?`), (m) => {
      load.addKg = -(isLb(m[2]) ? lbToKg(num(m[1])) : num(m[1]));
    }) ||
    // il «+» con l'unità o con la virgola; «4x6+6» e «2x15 + 1xMAX» restano serie
    cut(new RegExp(`\\+\\s*(${N})\\s*(${UNIT})|\\+\\s*(\\d+[.,]\\d+)(?![\\d.,]|\\s*[X%])`), (m) => {
      const v = m[1] ?? m[3];
      const kg = isLb(m[2]) ? lbToKg(num(v)) : num(v);
      if (load.bodyweight) load.kg = [kg];
      else load.addKg = kg;
    });
  // «manubri da 12», «2 manubri da 10», «KB da 16», «kettlebell 24»
  cut(new RegExp(`(?:(?<![\\d.,X]\\s*)\\d\\s+)?(MANUBRI|MANUBRIO|KB|KETTLEBELL|DISCHI|DISCO)\\s*(?:DA\\s*)?(${N})\\s*(${UNIT})?(${PER_SIDE})?`), (m) => {
    load.kg = [isLb(m[3]) ? lbToKg(num(m[2])) : num(m[2])];
    if (/MANUBRI$|DISCH|DISCO/.test(m[1]) || m[4]) load.perSide = true;
  });
  // «40 kg», «60/65/70 kg», «20-24 kg», «12,5kg per lato»: il numero non deve venire subito dopo una «x» (3x10 kg)
  if (!load.kg) {
    cut(new RegExp(`(?<!X\\s*)(?<![\\d.,/\\-–])(${LIST})\\s*(${UNIT})(${PER_SIDE})?`), (m) => {
      Object.assign(load, toKg(m[1], m[2]));
      if (isLb(m[2])) load.fromLb = true;
      sideAfter(m, 3);
    });
  }
  // «kg 40», «carico 40», «peso: 60/65», «carico: 40 kg»
  if (!load.kg) {
    cut(new RegExp(`(?<![A-Z])(?:KG|CARICO|PESO|LBS?)\\s*[:=]?\\s*(${LIST})(?![\\d.,]|\\s*%)(?:\\s*(${UNIT}))?(${PER_SIDE})?`), (m) => {
      Object.assign(load, toKg(m[1], m[2]));
      sideAfter(m, 3);
    });
  }
  // «3x10x40», «4x8-10x60»: il terzo numero è il carico
  if (!load.kg) {
    cut(new RegExp(`(\\d+\\s*X\\s*\\d+(?:\\s*-\\s*\\d+)?)\\s*X\\s*(${N})(?![\\d.,]|\\s*%)`), (m) => {
      load.kg = [num(m[2])];
      s = s.replace(m[0], ` ${m[1]} `);
    });
  }
  // «3x10 @ 40»: con «@» un numero fino a 10 è l'RPE (lo legge parsePrescription), da 11 in su sono chili
  if (!load.kg) {
    cut(new RegExp(`@\\s*(${N})(?![\\d.,]|\\s*%)`), (m) => {
      const v = num(m[1]);
      if (v > 10) load.kg = [v];
      else s = `${s} RPE ${m[1]}`;
    });
  }
  // «con 40», «a 40» dopo serie e ripetizioni («4x8 con 40»)
  if (!load.kg) {
    cut(new RegExp(`(\\d\\s*X\\s*\\d+(?:\\s*-\\s*\\d+)?\\s*)(?:CON|A)\\s+(${N})(?![\\d.,]|\\s*[%'’"″X]|\\s*(?:MIN|SEC|RIP|REP|SERIE|VOLT))`), (m) => {
      load.kg = [num(m[2])];
      s = s.replace(m[0], ` ${m[1]} `);
    });
  }
  // «4x8 60», «4x8 (60)», «4x8 - 60»: un numero solo dopo serie e ripetizioni, alla fine della cella, è il carico.
  // Con il trattino o la barra deve essere oltre le ripetizioni (> 30): «4x8 - 10» resta una forbice.
  if (!load.kg) {
    const m = s.match(new RegExp(`^(\\s*\\d+\\s*X\\s*\\d+(?:\\s*[-/]\\s*\\d+)?)(?:\\s*\\(\\s*(${N})\\s*\\)|\\s+(${N})|\\s+[-–/]\\s*(${N}))\\s*$`));
    const v = m ? num(m[2] ?? m[3] ?? m[4]) : 0;
    if (m && v > 0 && v <= 500 && (m[4] === undefined || v > 30)) {
      load.kg = [v];
      s = `${m[1]} `;
    }
  }
  // «per lato» senza un carico vicino: lo legge parsePrescription
  return Object.keys(load).length ? { rest: s, load } : { rest: s };
}

/** Intestazione di una colonna o di una riga con il carico del coach: «CARICO», «KG», «PESO (kg)», «CARICO 2 SETT.». «Peso morto» no. */
export const LOAD_HEADER_RE = /^(?:carich?[io]|kg|kili|chili|pes[oi]|load|weight)(?:\s*\(?\s*(?:kg|lbs?)\s*\)?)?\s*[:.]?\s*(?:\d+\s*[°ª^]?\s*(?:settimana|sett|week|wk)\.?)?\s*$/i;

/**
 * Carico scritto dal coach in una colonna o in una riga a parte («CARICO»): «60», «60 kg», «60/65/70», «20-24»,
 * «+2,5», «-5», «manubri da 12», «corpo libero», «piastra 7». La percentuale («70%») la legge exercisePrescription.
 */
export function columnLoad(raw: string | undefined | null): LoadSpec | undefined {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!t || /%/.test(t)) return undefined;
  // «+2,5», «+5», «-5»: rispetto all'ultima volta
  const delta = t.match(new RegExp(`^([+\\-–])\\s*(${N})\\s*(${UNIT})?$`));
  if (delta) {
    const v = isLb(delta[3]) ? lbToKg(num(delta[2])) : num(delta[2]);
    return v > 0 ? { addKg: delta[1] === '+' ? v : -v } : undefined;
  }
  const { load } = extractLoad(/^\d/.test(t) ? `CARICO ${t}` : t);
  if (!load) return undefined;
  if (load.kg?.some((x) => !Number.isFinite(x) || x <= 0 || x > 500)) return undefined;
  return load;
}

/**
 * Carico che l'atleta ha scritto a mano nella cella dopo la serie: «75. 7-6» → [75], «40/42,5» → [40, 42.5],
 * «16/18 all. 11-9» → [16, 18], «40 kg», «3X10 · 40/42,5 kg» (nota dell'app). null se non c'è un carico.
 * Le liste di ripetizioni («10-8-6», «11/10/8», «15/14/12 rip») non sono carichi.
 */
export function athleteLoads(raw: string | undefined | null): number[] | null {
  const t0 = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!t0) return null;
  // nota dell'app dopo la prescrizione: «3X10 · 40/42,5 kg»
  const t = t0.includes(' · ') ? t0.split(' · ').slice(1).join(' · ').trim() : t0;
  if (/rip\.?$/i.test(t)) return null;
  const m = t.match(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?)*)\s*(kg|lbs?|libbre)?\.?(?![\d,]|\s*[x×%'’"″]|\s*-\s*\d)(?:\s*(.*))?$/i);
  if (!m) return null;
  const list = m[1].split('/').map((x) => num(x.trim()));
  const rest = (m[3] ?? '').trim();
  // «12/10/8» da solo è una piramide di ripetizioni, non di carichi
  const descendingReps = list.length >= 3 && list.every((x, i) => Number.isInteger(x) && x <= 30 && (i === 0 || x < list[i - 1]));
  if (descendingReps && !m[2]) return null;
  // dopo il carico ci sono le ripetizioni fatte o una parola («all.», «sed.», «face pull. 7-7»), non serie e ripetizioni
  if (rest && /\d\s*[x×]\s*\d|serie|max/i.test(rest)) return null;
  const lb = !!m[2] && /^l/i.test(m[2]);
  const kg = list.map((x) => (lb ? lbToKg(x) : x));
  if (kg.some((x) => !Number.isFinite(x) || x <= 0 || x > 500)) return null;
  return kg;
}

/** Arrotonda al passo dei dischi (0,5 kg di base) */
const roundTo = (n: number, step = 0.5) => Math.round(n / step) * step;

/**
 * Carichi iniziali delle serie di un esercizio.
 * - il carico scritto dal coach per la settimana vince;
 * - poi i pesi dell'ultima volta (o quelli scritti a mano nel foglio), con l'eventuale «+2,5 kg»;
 * - la percentuale del massimale si calcola sul massimale stimato, se c'è;
 * - altrimenti il valore di riserva (0 per il corpo libero).
 */
export function plannedWeights(opts: {
  sets: number;
  load?: LoadSpec;
  percent?: number;
  /** pesi dell'ultima volta, serie per serie */
  last: number[];
  /** pesi scritti a mano nel foglio (settimana più vicina) */
  sheet?: number[];
  /** massimale stimato dell'esercizio */
  oneRepMax?: number;
  fallback: number;
}): number[] {
  const { sets, load, percent, last, sheet, oneRepMax, fallback } = opts;
  const pick = (list: number[] | undefined, i: number) => (list && list.length ? list[Math.min(i, list.length - 1)] : undefined);
  return Array.from({ length: sets }, (_, i) => {
    const coach = pick(load?.kg, i);
    if (coach !== undefined) return coach;
    if (percent && oneRepMax && oneRepMax > 0 && !load?.bodyweight) return roundTo((oneRepMax * percent) / 100, 0.5);
    const base = pick(last, i) ?? pick(sheet, i);
    if (load?.addKg) return Math.max(0, roundTo((base ?? 0) + load.addKg, 0.25));
    if (base !== undefined) return base;
    return load?.bodyweight ? 0 : fallback;
  });
}

const kgText = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');

/** «40 kg», «60/65/70 kg», «20-24 kg per lato», «corpo libero + 10 kg», «+2,5 kg», «piastra 7» */
export function describeLoad(load: LoadSpec | undefined): string {
  if (!load) return '';
  const parts: string[] = [];
  if (load.kg?.length) {
    const kg = load.kgMax ? `${kgText(load.kg[0])}-${kgText(load.kgMax)} kg` : `${load.kg.map(kgText).join('/')} kg`;
    parts.push(load.bodyweight ? t('corpo libero + {kg}', { kg }) : kg);
  } else if (load.bodyweight) parts.push(t('corpo libero'));
  if (load.addKg) parts.push(`${load.addKg > 0 ? '+' : '−'}${kgText(Math.abs(load.addKg))} kg`);
  if (load.perSide && load.kg?.length) parts.push(t('per lato'));
  if (load.machine !== undefined) parts.push(t('posizione {n}', { n: load.machine }));
  return parts.join(' ');
}
