/**
 * Collegamento degli esercizi di Strong e Hevy (nomi inglesi come «Bench Press (Barbell)») a quelli di Ferro.
 *
 * 1. Tabella di nomi inglesi → esercizio della libreria (free-exercise-db). L'attrezzo tra parentesi conta:
 *    «Bench Press (Dumbbell)» è la panca con i manubri. Vince l'espressione più lunga contenuta nel nome.
 * 2. Nomi personalizzati in italiano (Hevy e Strong permettono di crearne): il collegamento della scheda
 *    (lib/exerciseMatch.ts), accettato solo se sicuro.
 * 3. Poi, in quest'ordine: l'esercizio della scheda con lo stesso collegamento o lo stesso nome (così record e
 *    ultimi carichi continuano), l'esercizio del catalogo di Ferro (nome italiano della scheda di esecuzione),
 *    altrimenti l'esercizio resta con il suo nome: lo si può collegare a mano prima di importare.
 */
import type { WorkoutProgram } from '../types';
import type { LibraryExercise } from './exerciseLibrary';
import { normalize } from './exerciseLibrary';
import { matchExercise, nameTokens } from './exerciseMatch';
import { readJSON, writeJSON } from './storage';

type Alias = [phrase: string, id: string, not?: string];
// nomi di Strong e Hevy; l'attrezzo tra parentesi diventa una parola del nome (barbell, dumbbell, cable, machine…)
const EN_ALIASES: Alias[] = [
  // petto
  ['bench press', 'Barbell_Bench_Press_-_Medium_Grip'],
  ['bench press dumbbell', 'Dumbbell_Bench_Press'],
  ['dumbbell press', 'Dumbbell_Bench_Press', 'shoulder incline decline'],
  ['bench press smith', 'Smith_Machine_Bench_Press'],
  ['bench press machine', 'Machine_Bench_Press', 'smith'],
  ['close grip bench press', 'Close-Grip_Barbell_Bench_Press'],
  ['incline bench press', 'Barbell_Incline_Bench_Press_-_Medium_Grip'],
  ['incline bench press dumbbell', 'Incline_Dumbbell_Press'],
  ['incline dumbbell press', 'Incline_Dumbbell_Press'],
  ['incline bench press smith', 'Smith_Machine_Incline_Bench_Press'],
  ['decline bench press', 'Decline_Barbell_Bench_Press'],
  ['decline bench press dumbbell', 'Decline_Dumbbell_Bench_Press'],
  ['floor press', 'Floor_Press'],
  ['chest press', 'Leverage_Chest_Press'],
  ['incline chest press', 'Leverage_Incline_Chest_Press'],
  ['chest press cable', 'Cable_Chest_Press'],
  ['chest fly', 'Dumbbell_Flyes'],
  ['dumbbell fly', 'Dumbbell_Flyes'],
  ['incline chest fly', 'Incline_Dumbbell_Flyes'],
  ['chest fly machine', 'Butterfly'],
  ['pec deck', 'Butterfly'],
  ['butterfly', 'Butterfly'],
  ['chest fly cable', 'Cable_Crossover'],
  ['cable fly', 'Cable_Crossover'],
  ['cable crossover', 'Cable_Crossover'],
  ['low cable fly', 'Low_Cable_Crossover'],
  ['dip', 'Parallel_Bar_Dip'],
  ['chest dip', 'Dips_-_Chest_Version'],
  ['triceps dip', 'Dips_-_Triceps_Version'],
  ['bench dip', 'Bench_Dips'],
  ['dip machine', 'Dip_Machine'],
  ['dip assisted', 'Dip_Machine'],
  ['push up', 'Pushups'],
  ['pushup', 'Pushups'],
  // gambe
  ['squat', 'Barbell_Squat'],
  ['back squat', 'Barbell_Squat'],
  ['front squat', 'Front_Barbell_Squat'],
  ['goblet squat', 'Goblet_Squat'],
  ['hack squat', 'Hack_Squat'],
  ['squat smith', 'Smith_Machine_Squat'],
  ['squat bodyweight', 'Bodyweight_Squat'],
  ['air squat', 'Bodyweight_Squat'],
  ['split squat', 'Split_Squat_with_Dumbbells'],
  ['bulgarian split squat', 'Split_Squat_with_Dumbbells'],
  ['leg press', 'Leg_Press'],
  ['calf press', 'Calf_Press_On_The_Leg_Press_Machine'],
  ['deadlift', 'Barbell_Deadlift'],
  ['romanian deadlift', 'Romanian_Deadlift'],
  ['romanian deadlift dumbbell', 'Stiff-Legged_Dumbbell_Deadlift'],
  ['stiff leg deadlift', 'Stiff-Legged_Barbell_Deadlift'],
  ['straight leg deadlift', 'Stiff-Legged_Barbell_Deadlift'],
  ['rdl', 'Romanian_Deadlift'],
  ['sumo deadlift', 'Sumo_Deadlift'],
  ['trap bar deadlift', 'Trap_Bar_Deadlift'],
  ['deficit deadlift', 'Deficit_Deadlift'],
  ['good morning', 'Good_Morning'],
  ['hip thrust', 'Barbell_Hip_Thrust'],
  ['glute bridge', 'Barbell_Glute_Bridge'],
  ['single leg glute bridge', 'Single_Leg_Glute_Bridge'],
  ['glute kickback', 'Glute_Kickback'],
  ['lunge', 'Dumbbell_Lunges'],
  ['lunge barbell', 'Barbell_Lunge'],
  ['walking lunge', 'Bodyweight_Walking_Lunge'],
  ['walking lunge barbell', 'Barbell_Walking_Lunge'],
  ['reverse lunge', 'Dumbbell_Rear_Lunge'],
  ['step up', 'Dumbbell_Step_Ups'],
  ['leg extension', 'Leg_Extensions'],
  ['leg curl', 'Lying_Leg_Curls'],
  ['lying leg curl', 'Lying_Leg_Curls'],
  ['seated leg curl', 'Seated_Leg_Curl'],
  ['calf raise', 'Standing_Calf_Raises'],
  ['standing calf raise', 'Standing_Calf_Raises'],
  ['seated calf raise', 'Seated_Calf_Raise'],
  ['hip abductor', 'Thigh_Abductor'],
  ['hip abduction', 'Thigh_Abductor'],
  ['hip adductor', 'Thigh_Adductor'],
  ['hip adduction', 'Thigh_Adductor'],
  ['back extension', 'Hyperextensions_Back_Extensions'],
  ['hyperextension', 'Hyperextensions_Back_Extensions'],
  // spalle
  ['overhead press', 'Barbell_Shoulder_Press'],
  ['shoulder press', 'Dumbbell_Shoulder_Press'],
  ['shoulder press barbell', 'Barbell_Shoulder_Press'],
  ['overhead press dumbbell', 'Dumbbell_Shoulder_Press'],
  ['seated overhead press dumbbell', 'Seated_Dumbbell_Press'],
  ['seated shoulder press dumbbell', 'Seated_Dumbbell_Press'],
  ['shoulder press machine', 'Machine_Shoulder_Military_Press'],
  ['overhead press machine', 'Machine_Shoulder_Military_Press'],
  ['overhead press smith', 'Smith_Machine_Overhead_Shoulder_Press'],
  ['shoulder press smith', 'Smith_Machine_Overhead_Shoulder_Press'],
  ['military press', 'Standing_Military_Press'],
  ['push press', 'Push_Press'],
  ['arnold press', 'Arnold_Dumbbell_Press'],
  ['lateral raise', 'Side_Lateral_Raise'],
  ['lateral raise cable', 'Cable_Seated_Lateral_Raise'],
  ['front raise', 'Front_Dumbbell_Raise'],
  ['front raise cable', 'Front_Cable_Raise'],
  ['front raise plate', 'Front_Plate_Raise'],
  ['reverse fly', 'Reverse_Flyes'],
  ['rear delt fly', 'Reverse_Flyes'],
  ['reverse fly machine', 'Reverse_Machine_Flyes'],
  ['rear delt fly machine', 'Reverse_Machine_Flyes'],
  ['reverse fly cable', 'Cable_Rear_Delt_Fly'],
  ['rear delt fly cable', 'Cable_Rear_Delt_Fly'],
  ['face pull', 'Face_Pull'],
  ['shrug', 'Barbell_Shrug'],
  ['shrug dumbbell', 'Dumbbell_Shrug'],
  ['upright row', 'Upright_Barbell_Row'],
  ['upright row cable', 'Upright_Cable_Row'],
  // schiena
  ['pull up', 'Pullups'],
  ['pullup', 'Pullups'],
  ['chin up', 'Chin-Up'],
  ['chinup', 'Chin-Up'],
  ['pull up assisted', 'Band_Assisted_Pull-Up'],
  ['assisted pull up', 'Band_Assisted_Pull-Up'],
  ['pull up weighted', 'Weighted_Pull_Ups'],
  ['weighted pull up', 'Weighted_Pull_Ups'],
  ['muscle up', 'Muscle_Up'],
  ['lat pulldown', 'Wide-Grip_Lat_Pulldown'],
  ['pulldown', 'Wide-Grip_Lat_Pulldown'],
  ['close grip lat pulldown', 'Close-Grip_Front_Lat_Pulldown'],
  ['lat pulldown close grip', 'Close-Grip_Front_Lat_Pulldown'],
  ['reverse grip lat pulldown', 'Underhand_Cable_Pulldowns'],
  ['underhand lat pulldown', 'Underhand_Cable_Pulldowns'],
  ['single arm lat pulldown', 'One_Arm_Lat_Pulldown'],
  ['straight arm pulldown', 'Straight-Arm_Pulldown'],
  ['pullover', 'Bent-Arm_Dumbbell_Pullover'],
  ['seated row', 'Seated_Cable_Rows'],
  ['cable row', 'Seated_Cable_Rows'],
  ['seated cable row', 'Seated_Cable_Rows'],
  ['bent over row', 'Bent_Over_Barbell_Row'],
  ['barbell row', 'Bent_Over_Barbell_Row'],
  ['pendlay row', 'Bent_Over_Barbell_Row'],
  ['bent over row dumbbell', 'Bent_Over_Two-Dumbbell_Row', 'one single arm'],
  ['dumbbell row', 'One-Arm_Dumbbell_Row'],
  ['one arm row', 'One-Arm_Dumbbell_Row'],
  ['single arm row', 'One-Arm_Dumbbell_Row'],
  ['bent over one arm row', 'One-Arm_Dumbbell_Row'],
  ['t bar row', 'T-Bar_Row_with_Handle'],
  ['iso lateral row', 'Leverage_Iso_Row'],
  ['row machine', 'Leverage_Iso_Row', 'rowing'],
  ['seated row machine', 'Leverage_Iso_Row'],
  ['inverted row', 'Inverted_Row'],
  // braccia
  ['bicep curl', 'Barbell_Curl'],
  ['biceps curl', 'Barbell_Curl'],
  ['bicep curl dumbbell', 'Dumbbell_Bicep_Curl'],
  ['biceps curl dumbbell', 'Dumbbell_Bicep_Curl'],
  ['dumbbell curl', 'Dumbbell_Bicep_Curl'],
  ['bicep curl cable', 'Standing_Biceps_Cable_Curl'],
  ['biceps curl cable', 'Standing_Biceps_Cable_Curl'],
  ['cable curl', 'Standing_Biceps_Cable_Curl'],
  ['ez bar curl', 'EZ-Bar_Curl'],
  ['curl ez', 'EZ-Bar_Curl'],
  ['hammer curl', 'Hammer_Curls'],
  ['hammer curl cable', 'Cable_Hammer_Curls_-_Rope_Attachment'],
  ['preacher curl', 'Preacher_Curl'],
  ['preacher curl machine', 'Machine_Preacher_Curls'],
  ['preacher curl dumbbell', 'One_Arm_Dumbbell_Preacher_Curl'],
  ['concentration curl', 'Concentration_Curls'],
  ['reverse curl', 'Reverse_Barbell_Curl'],
  ['wrist curl', 'Palms-Up_Barbell_Wrist_Curl_Over_A_Bench'],
  ['triceps pushdown', 'Triceps_Pushdown'],
  ['tricep pushdown', 'Triceps_Pushdown'],
  ['pushdown', 'Triceps_Pushdown'],
  ['triceps rope pushdown', 'Triceps_Pushdown_-_Rope_Attachment'],
  ['pushdown rope', 'Triceps_Pushdown_-_Rope_Attachment'],
  ['triceps extension', 'Standing_Dumbbell_Triceps_Extension'],
  ['tricep extension', 'Standing_Dumbbell_Triceps_Extension'],
  ['overhead triceps extension cable', 'Cable_Rope_Overhead_Triceps_Extension'],
  ['triceps extension cable', 'Cable_Rope_Overhead_Triceps_Extension'],
  ['skullcrusher', 'Lying_Triceps_Press'],
  ['skull crusher', 'Lying_Triceps_Press'],
  ['lying triceps extension', 'Lying_Triceps_Press'],
  ['skullcrusher ez', 'EZ-Bar_Skullcrusher'],
  ['triceps kickback', 'Tricep_Dumbbell_Kickback'],
  ['tricep kickback', 'Tricep_Dumbbell_Kickback'],
  // addome
  ['crunch', 'Crunches'],
  ['cable crunch', 'Cable_Crunch'],
  ['crunch machine', 'Ab_Crunch_Machine'],
  ['decline crunch', 'Decline_Crunch'],
  ['sit up', 'Sit-Up'],
  ['plank', 'Plank'],
  ['hanging leg raise', 'Hanging_Leg_Raise'],
  ['hanging knee raise', 'Hanging_Leg_Raise'],
  ['leg raise', 'Flat_Bench_Lying_Leg_Raise'],
  ['lying leg raise', 'Flat_Bench_Lying_Leg_Raise'],
  ['russian twist', 'Russian_Twist'],
  ['ab wheel', 'Ab_Roller'],
  ['ab rollout', 'Ab_Roller'],
  ['mountain climber', 'Mountain_Climbers'],
  // completi e cardio
  ['kettlebell swing', 'One-Arm_Kettlebell_Swings'],
  ['farmers walk', 'Farmers_Walk'],
  ['farmer walk', 'Farmers_Walk'],
  ['farmers carry', 'Farmers_Walk'],
  ['battle rope', 'Battling_Ropes'],
  ['box jump', 'Front_Box_Jump'],
  ['jump rope', 'Rope_Jumping'],
  ['sled push', 'Sled_Push'],
  ['power clean', 'Power_Clean'],
  ['hang clean', 'Hang_Clean'],
  ['clean and jerk', 'Clean_and_Jerk'],
  ['running', 'Running_Treadmill'],
  ['treadmill', 'Running_Treadmill'],
  ['walking', 'Walking_Treadmill'],
  ['cycling', 'Bicycling_Stationary'],
  ['indoor cycling', 'Bicycling_Stationary'],
  ['bike', 'Bicycling_Stationary', 'air assault'],
  ['spinning', 'Bicycling_Stationary'],
  ['rowing', 'Rowing_Stationary'],
  ['rowing machine', 'Rowing_Stationary'],
  ['rower', 'Rowing_Stationary'],
  ['elliptical', 'Elliptical_Trainer'],
  ['stair climber', 'Stairmaster'],
  ['stairmaster', 'Stairmaster'],
  ['air bike', 'Air_Bike'],
  ['assault bike', 'Air_Bike']
];

/** Parole del nome inglese, con l'attrezzo tra parentesi in fondo: «Bench Press (Barbell)» → bench, press, barbell. */
export function englishNameTokens(name: string): string[] {
  return nameTokens(name.replace(/[()[\]]/g, ' ').replace(/-/g, ' '));
}

const EN_TOKENS = EN_ALIASES.map(([phrase, id, not]) => ({ tokens: englishNameTokens(phrase), id, not: not ? englishNameTokens(not) : [] }));
/** Per i test: tutti gli esercizi a cui punta la tabella inglese. */
export const EN_ALIAS_IDS = [...new Set(EN_ALIASES.map(([, id]) => id))];

/** Esercizio della libreria per un nome inglese di Strong o Hevy, solo dalla tabella. */
export function englishMatch(name: string): string | undefined {
  const tokens = englishNameTokens(name);
  let best: { id: string; score: number } | undefined;
  for (const a of EN_TOKENS) {
    if (!a.tokens.every((t) => tokens.includes(t)) || a.not.some((t) => tokens.includes(t))) continue;
    const score = a.tokens.length * 10 - tokens.indexOf(a.tokens[0]);
    if (!best || score > best.score) best = { id: a.id, score };
  }
  return best?.id;
}

// parole da palestra italiane: con queste il nome è italiano e vale la tabella della scheda
const ITALIAN = new Set(['panca', 'manubri', 'manubrio', 'bilanciere', 'cavi', 'cavo', 'macchina', 'alzate', 'croci', 'rematore', 'trazioni', 'stacco', 'stacchi', 'affondi', 'spinte', 'distensioni', 'pressa', 'polpacci', 'tricipiti', 'bicipiti', 'addominali', 'piegamenti', 'lento', 'seduto', 'piedi', 'tirate', 'scrollate', 'glutei', 'gambe', 'corsa', 'cyclette', 'tapis']);

/** Esercizio della libreria per un nome del file (inglese o italiano), oppure undefined. */
export function libraryIdFor(name: string, library: LibraryExercise[]): string | undefined {
  const known = new Set(library.map((e) => e.id));
  const en = englishMatch(name);
  if (en && known.has(en)) return en;
  const m = matchExercise(name, library);
  if (!m.id) return undefined;
  if (m.how === 'parole') return m.id;
  // parole intere, non radici: la radice di «pressa» è la stessa di «press»
  return normalize(name).split(' ').some((w) => ITALIAN.has(w)) ? m.id : undefined;
}

/* ---------- destinazione di ogni esercizio ---------- */

export type TargetKind = 'scheda' | 'catalogo' | 'nome';

export interface ImportTarget {
  kind: TargetKind;
  exerciseId: string;
  exerciseName: string;
  libraryId?: string;
}

/** id stabile per un esercizio fuori dalla scheda: lo stesso esercizio di Strong e di Hevy finisce insieme. */
export const catalogExerciseId = (libraryId: string) => `lib-${libraryId}`;
export const nameExerciseId = (name: string) => `imp-${normalize(name).replace(/\s+/g, '-').slice(0, 60) || 'esercizio'}`;

export interface TargetContext {
  program: WorkoutProgram;
  library: LibraryExercise[];
  /** nome italiano del catalogo (schede di esecuzione) per un esercizio della libreria, se c'è */
  catalogName?: (libraryId: string) => string | undefined;
}

/** Esercizio della scheda con questo collegamento alla libreria (o lo stesso nome). */
function programExercise(ctx: TargetContext, libraryId: string | undefined, name: string) {
  const all = ctx.program.days.flatMap((d) => d.exercises);
  const sameName = name ? all.find((e) => normalize(e.name) === normalize(name)) : undefined;
  if (sameName) return sameName;
  if (!libraryId) return undefined;
  return all.find((e) => (e.libraryId ?? matchExercise(e.name, ctx.library).id) === libraryId);
}

export function targetForLibrary(ctx: TargetContext, libraryId: string, originalName: string): ImportTarget {
  const inProgram = programExercise(ctx, libraryId, '');
  if (inProgram) return { kind: 'scheda', exerciseId: inProgram.id, exerciseName: inProgram.name, libraryId };
  return { kind: 'catalogo', exerciseId: catalogExerciseId(libraryId), exerciseName: ctx.catalogName?.(libraryId) ?? originalName, libraryId };
}

export const keepName = (name: string): ImportTarget => ({ kind: 'nome', exerciseId: nameExerciseId(name), exerciseName: name });

/** Proposta automatica per un esercizio del file. */
export function autoTarget(name: string, ctx: TargetContext): ImportTarget {
  const libraryId = libraryIdFor(name, ctx.library);
  const inProgram = programExercise(ctx, libraryId, name);
  if (inProgram) return { kind: 'scheda', exerciseId: inProgram.id, exerciseName: inProgram.name, libraryId };
  if (libraryId) return targetForLibrary(ctx, libraryId, name);
  return keepName(name);
}

/* ---------- scelte fatte a mano, ricordate per il prossimo import ---------- */

const KEY = 'irontrack:import-links';
type Saved = Record<string, ImportTarget>;
const savedKey = (name: string) => normalize(name);

export function loadImportChoices(): Saved {
  const raw = readJSON<unknown>(KEY, {});
  return raw && typeof raw === 'object' ? (raw as Saved) : {};
}

export function saveImportChoice(name: string, target: ImportTarget) {
  writeJSON(KEY, { ...loadImportChoices(), [savedKey(name)]: target });
}

export function savedChoice(saved: Saved, name: string): ImportTarget | undefined {
  const s = saved[savedKey(name)];
  return s && typeof s.exerciseId === 'string' && typeof s.exerciseName === 'string' ? s : undefined;
}
