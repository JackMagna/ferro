import type { ProgramDay, ProgramExercise, SectionType, WorkoutProgram } from '../types';
import { LOAD_HEADER_RE } from './load';
import { parsePrescription } from './prescription';
import { t } from './i18n';

/**
 * Schede a tabella, senza le colonne delle settimane: una riga di intestazione
 * «Esercizio | Serie | Ripetizioni | Recupero | Carico | Note» (o «Serie x rip») e sotto gli esercizi.
 * I giorni sono le righe con un testo solo sopra l'intestazione («SCHEDA A», «GIORNO 1», «LUNEDÌ - PETTO»)
 * oppure il testo nella prima cella dell'intestazione («GIORNO 1 | Serie x rip | Recupero»).
 * oppure una colonna a parte («Day | Exercise | Sets | Reps»), scritta su ogni riga o solo sulla prima del giorno.
 * Le colonne «Set 1 | Set 2 | Set 3» accanto a «Sets» e «Reps» sono spazio per l'atleta e si saltano; senza «Sets»
 * danno il numero di serie, senza «Reps» le ripetizioni serie per serie («12 | 10 | 8»).
 * È una settimana sola; il carico del coach va in coachLoads[1]. Nel foglio non si scrive niente (niente sheetRow).
 */

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();

const HEAD = {
  day: /^(?:giorn[oi]|days?|workout(?:\s+day)?|training\s+day)\s*:?$/i,
  name: /^(?:esercizi[oi]?|exercises?|exercise\s+name|nome(?:\s+esercizio)?|movimento|movements?)\s*:?$/i,
  setN: /^(?:serie|set)\s*#?\s*\d{1,2}\s*:?$/i,
  sets: /^(?:n\.?\s*|(?:target|working|work|planned|no\.?\s*of)\s+)?(?:serie|sets?|series)\s*:?$/i,
  reps: /^(?:(?:target|planned)\s+)?(?:rep\s+range|ripetizioni|ripet\.?|rip\.?|reps?|repetitions?)\s*:?$/i,
  setsReps: /^(?:(?:serie|sets?)\s*(?:[x×/]|e|and)\s*(?:rip\w*|reps?)\.?|schema|prescrizione|volume)\s*:?$/i,
  rest: /^(?:recupero|rec\.?|riposo|pausa|rest|recovery)(?:\s*\(.*\))?\s*:?$/i,
  note: /^(?:note|notes?|indicazioni|esecuzione|commenti?|tecnica|remarks?|comments?|cues?)\s*:?$/i
};

interface Columns { day: number; setN: number[]; name: number; sets: number; reps: number; setsReps: number; rest: number; load: number; note: number }

/** Riga di intestazione della tabella: serve almeno «Serie» e «Ripetizioni» (o «Serie x rip»). */
function headerOf(row: string[] | undefined): Columns | null {
  const cells = (row ?? []).map(clean);
  const find = (re: RegExp, from = 0) => cells.findIndex((c, j) => j >= from && re.test(c));
  const cols: Columns = {
    day: find(HEAD.day),
    setN: cells.flatMap((c, j) => (HEAD.setN.test(c) ? [j] : [])),
    name: find(HEAD.name),
    sets: find(HEAD.sets),
    reps: find(HEAD.reps),
    setsReps: find(HEAD.setsReps),
    rest: find(HEAD.rest),
    load: cells.findIndex((c, j) => j > 0 && LOAD_HEADER_RE.test(c)),
    note: find(HEAD.note)
  };
  const perSet = cols.setN.length > 1 && (cols.name >= 0 || /^(?:giorno|day)(?:\s|$)/i.test(cells[0] ?? ''));
  if (cols.setsReps < 0 && !perSet && (cols.sets < 0 || cols.reps < 0)) return null;
  // «Day» conta come colonna solo accanto a «Exercise»: da solo nella prima cella è il titolo del giorno
  if (cols.name < 0) cols.day = -1;
  // senza «Esercizio» il nome sta nella prima colonna, se non è già usata
  if (cols.name < 0) {
    const used = [cols.sets, cols.reps, cols.setsReps, cols.rest, cols.load, cols.note, ...cols.setN];
    if (used.includes(0)) return null;
    cols.name = 0;
  }
  return cols;
}

/** «90"», «2'», «1'30"», «90 sec», «2 min»; il numero solo: da 10 in su secondi, sotto minuti */
function restOf(v: string): number | undefined {
  if (!v) return undefined;
  const p = parsePrescription(`1X1 REC ${v}`).restSec;
  if (p !== undefined) return p;
  const bare = v.match(/^(\d+(?:[.,]\d+)?)$/);
  if (!bare) return undefined;
  const n = Number(bare[1].replace(',', '.'));
  return n >= 10 ? Math.round(n) : Math.round(n * 60);
}

/** «4» e «8» → «4x8»; «4» e «8-10» → «4x8-10»; «12/10/8» resta com'è; «4» e «MAX» → «4xMAX» */
function prescriptionOf(sets: string, reps: string, setsReps: string): string {
  if (setsReps) return setsReps;
  if (!reps) return /^\d+$/.test(sets) ? `${sets}x10` : '';
  if (!sets || /\d\s*[x×]\s*(?:\d|max)/i.test(reps)) return reps;
  // piramide già scritta serie per serie: «12/10/8», «12-10-8», «12,10,8»
  if ((reps.match(/\d+/g) ?? []).length >= 3) return reps;
  const n = sets.match(/^(\d+)/)?.[1];
  return n ? `${n}x${reps}` : reps;
}

/** «12 | 10 | 8» nelle colonne «Set 1…3» → «12/10/8»; «5 | 5 | 5» → «3x5». Con altro dentro o in salita (carichi) niente. */
function perSetReps(cells: string[]): string {
  const v = cells.filter(Boolean);
  if (v.length < 2 || !v.every((x) => /^\d{1,2}$/.test(x) && Number(x) > 0 && Number(x) <= 30) || v.some((x, i) => i > 0 && Number(x) > Number(v[i - 1]))) return '';
  return v.every((x) => x === v[0]) ? `${v.length}x${v[0]}` : v.join('/');
}

const isTitleRow = (cells: string[]) => cells.filter(Boolean).length === 1 && !!cells.find(Boolean) && !/^\d+([.,]\d+)?$/.test(cells.find(Boolean)!);
const sentenceCase = (s: string) => {
  const t = clean(s);
  if (!t || t !== t.toUpperCase() || t === t.toLowerCase()) return t;
  const lower = t.toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

/** null se il foglio non è una tabella di questo tipo. */
export function parseTableSheet(rows: string[][], tab = ''): { program: WorkoutProgram; warnings: string[]; exerciseCount: number } | null {
  const firstHeader = rows.findIndex((r) => headerOf(r) !== null);
  if (firstHeader < 0) return null;

  const warnings: string[] = [];
  const days: ProgramDay[] = [];
  let cols: Columns | null = null;
  let current: { title: string; exercises: ProgramExercise[] } | null = null;
  let pendingTitle = '';
  let dayCell = '';
  let dayHead = '';
  const close = () => {
    if (current?.exercises.length) {
      const n = days.length + 1;
      days.push({ id: `giorno-${n}`, title: current.title || `Giorno ${n}`, exercises: current.exercises });
    }
    current = null;
  };

  // titolo e atleta dalle righe sopra la prima tabella, se non sono il titolo del primo giorno
  const head = rows.slice(0, firstHeader).map((r) => (r ?? []).map(clean).filter(Boolean)).filter((c) => c.length);

  for (let i = firstHeader; i < rows.length; i++) {
    const cells = (rows[i] ?? []).map(clean);
    if (!cells.some(Boolean)) continue;
    const h = headerOf(rows[i]);
    if (h) {
      close();
      cols = h;
      dayCell = '';
      dayHead = h.day >= 0 ? cells[h.day] : '';
      // «GIORNO 1 | Serie x rip | Recupero»: il giorno è nella prima cella
      const own = h.name === 0 && cells[0] && !HEAD.name.test(cells[0]) ? cells[0] : '';
      const above = i === firstHeader ? head[head.length - 1] : undefined;
      const title = own || pendingTitle || (above && above.length === 1 && i === firstHeader && head.length ? above[0] : '');
      current = { title: sentenceCase(title), exercises: [] };
      pendingTitle = '';
      continue;
    }
    if (!cols) continue;
    const c = cols;
    const at = (j: number) => (j >= 0 ? cells[j] ?? '' : '');
    const name = at(c.name);
    const reps = at(c.reps);
    const sets = at(c.sets) || (c.sets < 0 && reps && c.setN.length ? String(c.setN.length) : '');
    const setsReps = at(c.setsReps) || (c.reps < 0 && c.setsReps < 0 ? perSetReps(c.setN.map(at)) : '');
    // colonna del giorno: un valore diverso da quello sopra apre un giorno nuovo («Day 1», «Push», «2» → «Day 2»)
    const day = at(c.day);
    if (day && day !== dayCell && name) {
      dayCell = day;
      close();
      current = { title: sentenceCase(/^\d+$/.test(day) ? `${dayHead} ${day}` : day), exercises: [] };
      pendingTitle = '';
    }
    if (isTitleRow(cells) && !sets && !reps && !setsReps) {
      // nuovo giorno senza ripetere l'intestazione («GIORNO 2», «Day 2»)
      if (current?.exercises.length) close();
      if (current) current.title = sentenceCase(cells.find(Boolean)!);
      else pendingTitle = cells.find(Boolean)!;
      continue;
    }
    if (name && !setsReps && c.reps < 0 && c.setN.some((j) => at(j))) {
      warnings.push(t('{name}: nelle colonne delle serie non riconosco le ripetizioni, lo salto.', { name: sentenceCase(name) }));
      continue;
    }
    if (!name || !(sets || reps || setsReps)) continue;
    if (!current) { current = { title: sentenceCase(pendingTitle), exercises: [] }; pendingTitle = ''; }
    const prescription = prescriptionOf(sets, reps, setsReps);
    const load = at(c.load);
    const note = at(c.note);
    const p = parsePrescription(prescription);
    const sectionType: SectionType = p.understood && p.isMax ? 'core' : 'progressione';
    current.exercises.push({
      id: `ex-${days.length + 1}-${current.exercises.length + 1}`,
      name: sentenceCase(name),
      note: note ? sentenceCase(note) : undefined,
      sectionType,
      restTimeSec: restOf(at(c.rest)) ?? p.restSec ?? (sectionType === 'core' ? 90 : 120),
      weeks: prescription ? { 1: prescription } : {},
      ...(load ? { coachLoads: { 1: load } } : {})
    });
  }
  close();

  const exerciseCount = days.reduce((n, d) => n + d.exercises.length, 0);
  if (!exerciseCount) return null;
  // la riga sopra la tabella che è diventata il titolo del primo giorno non è anche il titolo della scheda
  const titleRows = head.length && days[0]?.title === sentenceCase(head[head.length - 1][0] ?? '') ? head.slice(0, -1) : head;
  return {
    exerciseCount,
    warnings,
    program: {
      title: titleRows[0]?.[0] ? sentenceCase(titleRows[0][0]) : 'Programma palestra',
      athlete: '',
      trainer: '',
      totalWeeks: 1,
      days,
      guidelines: { modalitaEsecuzione: [], progressione: '', cedimento: '' },
      source: { tab, weekCols: {}, annotate: false }
    }
  };
}
