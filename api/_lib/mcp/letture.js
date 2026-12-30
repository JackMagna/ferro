// Dai documenti di Ferro a risposte brevi per l'assistente. Solo funzioni pure: niente rete, niente accesso.
import { readFileSync } from 'node:fs';

const GIORNO = 86_400_000;
export const DATA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const piuGiorni = (data, n) => new Date(Date.parse(`${data}T12:00:00Z`) + n * GIORNO).toISOString().slice(0, 10);

/** La data di oggi per la persona (il server gira in UTC). */
export function oggi(fuso, adesso = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(adesso).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

const numero = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const testo = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
const uno = (n) => Math.round(n * 10) / 10;
/** Toglie i campi vuoti: la risposta resta corta. */
const pieni = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && !v.length)));

export const semplice = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Tutte le parole cercate sono nel testo. */
const contiene = (dove, cosa) => {
  const h = semplice(dove);
  const parole = semplice(cosa).split(' ').filter(Boolean);
  return parole.length > 0 && parole.every((p) => h.includes(p));
};

/* ---------- dati che non escono ---------- */

/*
 * Regole di Google per i dati dei Fogli (Limited Use): quello che arriva dal foglio del coach, anche solo in parte,
 * non va a servizi di IA che possono usarlo per addestrarsi. Lo stesso vale per i dati letti da Google Health
 * dalle versioni fino alla 2.18. Nel dubbio il dato non esce.
 */
export const schedaDelFoglio = (p) => !!p?.source;
/** La scheda che l'assistente può vedere: null se arriva dal foglio. */
export const schedaVisibile = (p) => (schedaDelFoglio(p) ? null : p);
/**
 * Allenamento fatto con una scheda del foglio: nomi e giorni vengono da lì. Prima della 2.19 manca `fromSheet`:
 * basta un segno che il foglio c'era (allenamento da allineare, foglio collegato, scheda attuale o precedente).
 */
export function allenamentiVisibili(sedute, dati) {
  const foglio = !!dati.spreadsheetId || schedaDelFoglio(dati.program) || schedaDelFoglio(dati.previousProgram);
  return sedute.filter((s) => !(['program', 'bonus'].includes(TIPI[s.dayId] ?? 'program') && (s.fromSheet ?? (foglio || s.sheetsSynced != null))));
}
/** Le misure segnate senza `fromSheet` e già allineate col foglio possono avere valori presi da lì. */
export const misureVisibili = (misure) => misure.filter((m) => m.source !== 'Foglio' && m.source !== 'Google Health' && !(m.fromSheet ?? m.sheetsSynced === true));
/** Il battito letto da Google Health: allenamenti segnati lì (healthSynced) e non in Health Connect. */
const battitoDaGoogle = (s) => s.healthSynced === true && s.healthLogId !== 'hc' && !s.importedFrom;

/* ---------- allenamenti ---------- */

/** Una serie in poche lettere: «60 kg × 8», «25 min, 5 km», «40 kg × 10 (sx)». */
export function serie(s) {
  const pezzi = [];
  if (s.durationSec) pezzi.push(s.durationSec % 60 ? `${s.durationSec} s` : `${s.durationSec / 60} min`);
  if (s.distanceM) pezzi.push(s.distanceM >= 1000 ? `${Math.round(s.distanceM) / 1000} km` : `${s.distanceM} m`);
  if (s.reps || !pezzi.length) pezzi.unshift(`${s.weightKg ?? 0} kg × ${s.reps ?? 0}`);
  const scalate = lista(s.drops).map((d) => `${d.weightKg} kg × ${d.reps}`);
  return `${pezzi.join(', ')}${s.side ? ` (${s.side})` : ''}${scalate.length ? ` + drop ${scalate.join(', ')}` : ''}`;
}

/** Le stesse categorie di lib/lessons.ts, per chi legge da fuori. */
const TIPI = { lezione: 'class', orologio: 'watch', importata: 'imported', assistente: 'assistant', bonus: 'bonus' };

export function allenamento(s, salute) {
  const esercizi = new Map();
  for (const x of lista(s.sets)) {
    const nome = testo(x.exerciseName) ?? 'Esercizio';
    if (!esercizi.has(nome)) esercizi.set(nome, []);
    esercizi.get(nome).push(serie(x));
  }
  return pieni({
    id: s.id, date: s.date, title: testo(s.dayTitle), type: TIPI[s.dayId] ?? 'program', program_week: TIPI[s.dayId] ? undefined : numero(s.weekNumber),
    minutes: numero(s.durationMinutes), volume_kg: numero(s.totalVolumeKg) || undefined,
    exercises: [...esercizi].map(([name, sets]) => ({ name, sets })),
    blocks: lista(s.blockResults).map((b) => pieni({ title: testo(b.title), time_sec: numero(b.timeSec), rounds: numero(b.rounds), reps: numero(b.reps) })),
    // le note possono parlare di dolori o infortuni, il cardio è un dato sanitario
    notes: salute ? lista(s.notes).map((n) => `${n.exerciseName}: ${n.text}`) : undefined,
    avg_bpm: salute && !battitoDaGoogle(s) ? numero(s.avgBpm) : undefined, max_bpm: salute && !battitoDaGoogle(s) ? numero(s.maxBpm) : undefined
  });
}

/** Stessa formula dell'app (src/lib/stats.ts, Epley). */
export const massimale = (kg, rip) => (kg <= 0 || rip <= 0 ? 0 : rip === 1 ? kg : uno(kg * (1 + rip / 30)));

export function storico(sedute, cercato) {
  const nomi = new Map();
  for (const s of sedute) for (const x of lista(s.sets)) nomi.set(x.exerciseName, (nomi.get(x.exerciseName) ?? 0) + 1);
  const esatti = [...nomi.keys()].filter((n) => semplice(n) === semplice(cercato));
  const scelti = new Set(esatti.length ? esatti : [...nomi.keys()].filter((n) => contiene(n, cercato)));
  if (!scelti.size) {
    return { matched: [], logged_exercises: [...nomi].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([n]) => n) };
  }
  const righe = [];
  let migliore = null;
  for (const s of sedute) {
    for (const nome of scelti) {
      const mie = lista(s.sets).filter((x) => x.exerciseName === nome);
      if (!mie.length) continue;
      let punta = 0;
      for (const x of mie) {
        const m = massimale(x.weightKg ?? 0, x.reps ?? 0);
        punta = Math.max(punta, m);
        if (m > (migliore?.estimated_1rm_kg ?? 0)) migliore = { exercise: nome, date: s.date, set: serie(x), estimated_1rm_kg: m };
      }
      righe.push(pieni({ date: s.date, exercise: scelti.size > 1 ? nome : undefined, sets: mie.map(serie), estimated_1rm_kg: punta || undefined }));
    }
  }
  return pieni({ matched: [...scelti], best_set: migliore, sessions: righe });
}

/* ---------- scheda ---------- */

export function scheda(p, settimana) {
  const giorni = lista(p?.days);
  if (!giorni.length) return null;
  return pieni({
    title: testo(p.title), trainer: testo(p.trainer), total_weeks: numero(p.totalWeeks), start_date: testo(p.startDate),
    guidelines: [...(Array.isArray(p.guidelines?.modalitaEsecuzione) ? p.guidelines.modalitaEsecuzione : []), p.guidelines?.progressione, p.guidelines?.cedimento].map(testo).filter(Boolean),
    days: giorni.map((d) => pieni({
      id: d.id, title: testo(d.title), subtitle: testo(d.subtitle),
      blocks: lista(d.blocks).map((b) => pieni({ id: b.id, format: b.format, title: testo(b.title) ?? testo(b.rawText) })),
      exercises: lista(d.exercises).map((e) => pieni({
        name: testo(e.name), rest_sec: numero(e.restTimeSec), block: testo(e.blockId), note: testo(e.note), warmup: testo(e.warmupNote),
        ...(settimana
          ? { prescription: testo(e.weeks?.[settimana]), coach_load: testo(e.coachLoads?.[settimana]) }
          : { weeks: e.weeks, coach_loads: e.coachLoads })
      }))
    }))
  });
}

/* ---------- salute ---------- */

const MISURE = { weightKg: 'weight_kg', bodyFat: 'body_fat_percent', chestCm: 'chest_cm', waistCm: 'waist_cm', abdomenCm: 'abdomen_cm', hipsCm: 'hips_cm', armsCm: 'arms_cm', thighsCm: 'thighs_cm' };
export const misura = (m) => pieni({ date: m.date, ...Object.fromEntries(Object.entries(MISURE).map(([k, n]) => [n, numero(m[k])])), notes: testo(m.notes) });

const NUTRIENTI = { proteinG: 'protein_g', carbsG: 'carbs_g', fatG: 'fat_g', fiberG: 'fiber_g', sugarG: 'sugar_g', saltG: 'salt_g' };
const valori = (x) => Object.fromEntries(Object.entries(NUTRIENTI).map(([k, n]) => [n, numero(x[k])]));

export function diario(pasti, acqua, dal, al) {
  const giorni = [];
  for (let g = al; g >= dal; g = piuGiorni(g, -1)) {
    const cibi = pasti.filter((p) => p.date === g);
    const ml = numero(acqua?.[g]);
    if (!cibi.length && !ml) continue;
    const somma = (k) => uno(cibi.reduce((t, c) => t + (numero(c[k]) ?? 0), 0));
    giorni.push(pieni({
      date: g, water_ml: ml,
      totals: cibi.length ? { kcal: Math.round(somma('kcal')), protein_g: somma('proteinG'), carbs_g: somma('carbsG'), fat_g: somma('fatG') } : undefined,
      foods: cibi.map((c) => pieni({ meal: c.mealType, name: testo(c.name), grams: numero(c.grams), kcal: numero(c.kcal), ...valori(c) }))
    }));
  }
  return giorni;
}

export function dieta(p) {
  if (!Array.isArray(p?.days)) return null;
  return pieni({
    title: testo(p.title), nutritionist: testo(p.nutritionist), kcal_target: numero(p.kcalTarget), protein_g: numero(p.proteinG), carbs_g: numero(p.carbsG), fat_g: numero(p.fatG),
    water_ml: numero(p.waterMl), notes: testo(p.notes),
    days: lista(p.days).map((d) => pieni({
      title: testo(d.title), weekdays_monday_is_0: d.weekdays, training_day: typeof d.training === 'boolean' ? d.training : undefined,
      meals: lista(d.meals).map((m) => pieni({ meal: m.type, foods: testo(m.description), kcal: numero(m.kcal) }))
    }))
  });
}

/* ---------- archivi di Ferro ---------- */

// `new URL` con il percorso scritto per intero: così Vercel include questi file nella funzione
let esercizi;
const libreria = () => (esercizi ??= JSON.parse(readFileSync(new URL('../../../public/data/exercises.json', import.meta.url), 'utf8')));
export function cercaEsercizi(testoCercato, muscolo, attrezzo, massimo) {
  return libreria()
    .filter((e) => (!testoCercato || contiene(`${e.name} ${e.equipment ?? ''} ${e.primaryMuscles.join(' ')}`, testoCercato)) && (!muscolo || e.primaryMuscles.includes(muscolo)) && (!attrezzo || (e.equipment ?? 'none') === attrezzo))
    // i nomi più corti sono di solito le varianti base
    .sort((a, b) => a.name.length - b.name.length)
    .slice(0, massimo)
    .map((e) => pieni({ library_id: e.id, name: e.name, equipment: e.equipment, muscles: e.primaryMuscles, secondary: e.secondaryMuscles, level: e.level }));
}
export const esisteEsercizio = (id) => libreria().some((e) => e.id === id);

let alimenti;
const tabella = () => (alimenti ??= JSON.parse(readFileSync(new URL('../../../src/data/foods.json', import.meta.url), 'utf8')));
export function cercaAlimenti(cercato, massimo) {
  return tabella()
    .filter((a) => contiene(`${a.name} ${a.cat}`, cercato))
    .slice(0, massimo)
    .map((a) => ({ name: a.name, per_100g: { kcal: a.kcal, protein_g: a.p, carbs_g: a.c, fat_g: a.f, fiber_g: a.fib, sugar_g: a.sug, salt_g: a.salt } }));
}
