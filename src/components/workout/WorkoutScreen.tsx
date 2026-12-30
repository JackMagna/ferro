import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Heart } from '../ui/icons';
import { applyCommands, workoutModel, type RestChange } from '../../lib/workoutModel';
import { askWorkoutNotice, clearWorkoutNotice, onWorkoutRemote, pendingRemote, showWorkoutNotice } from '../../services/workoutNotice';
import { isWatchHeartRateOn, setWatchHeartRate, watchHeartRate } from '../../services/watch';
import { useHealthConsent } from '../privacy/HealthConsent';
import type { ProgramDay, ProgramExercise, SetLog, WorkoutProgram, WorkoutSession } from '../../types';
import { useLibrary } from '../../hooks/useLibrary';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { isPersonalRecord, lastSetsFor, volumeOf } from '../../lib/stats';
import { formatKg, formatLoad, newId, todayISO } from '../../lib/ids';
import { getFeedback, sound, subscribeFeedback, unlockAudio } from '../../lib/sound';
import { haptic } from '../../services/haptics';
import type { HeartRateConnection } from '../../services/heartRate';
import { BONUS_DAY_ID, computeBonusDay } from '../../lib/bonusDay';
import { buildDraft, clearDraft, completeSet, draftHasProgress, firstOpen, loadDraft, patchSet, saveDraft, suggestNext, withSwap, type ExerciseSwap, type WorkoutDraft } from './draft';
import { isUnilateral, setLabel, lastNoteFor, logicalIndexes, logicalSetCount, mergeSides, sessionNotes, splitSides, substituteId, swapOptions } from '../../lib/setDetails';
import { suggestLibraryId } from '../../lib/exerciseMatch';
import { normalize } from '../../lib/exerciseLibrary';
import { ExerciseNote } from './ExerciseNote';
import { PlatesCard } from './PlatesCard';
import { usesBarbell } from '../../lib/plates';
import { exercisePrescription } from '../../lib/prescription';
import { SwapPicker, type SwapOption } from './SwapPicker';
import { ExerciseList } from './ExerciseList';
import { SetLogger } from './SetLogger';
import { LoadProposalCard } from './LoadProposalCard';
import { proposeLoad } from '../../lib/progression';
import { getWeightStep } from '../../lib/weightStep';
import { CellSetLogger } from './CellSetLogger';
import { CellPanel, type CellPanelHandle, type CellRecord } from './CellPanel';
import { cellClock, cellNumber } from '../../lib/cells';
import { useCells } from '../../hooks/useCells';
import { ActivityLogger, BlockResultCard } from './ActivityLogger';
import { describePlan, planFor, type ActivityPlan } from '../../lib/activity';
import { ExerciseAside } from './ExerciseAside';
import { RestTimer } from './RestTimer';
import { armLockAlarm, lockAlarmEnabled } from '../../lib/lockAlarm';
import { HeartRateSheet } from './HeartRateSheet';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { EmptyState } from '../ui/EmptyState';
import { useToast } from '../ui/Toast';
import { t } from '../../lib/i18n';
import { usePlus } from '../../hooks/usePlus';
import { profileForDay } from '../../lib/dnd';
import { setWorkoutDnd } from '../../services/dnd';
import { Metronome } from './Metronome';

interface Props {
  /** la sezione è quella aperta: resta montata anche quando non si vede */
  visible?: boolean;
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  onFinish: (s: WorkoutSession) => void;
  onEditProgram: () => void;
  /** corregge la foto: collega l'esercizio (per nome, in tutta la scheda) a uno della libreria */
  onLinkExercise?: (name: string, libraryId: string | undefined, previous: string | undefined) => void;
}

export function WorkoutScreen({ visible = true, program, sessions, onFinish, onEditProgram, onLinkExercise }: Props) {
  const toast = useToast();
  const plus = usePlus();
  const { byId, list: library } = useLibrary();
  // doppio schermo (Surface Duo aperto su due schermi): a destra i comandi come su telefono, a sinistra foto e muscoli
  const dual = useMediaQuery('(horizontal-viewport-segments: 2)');
  // due colonne (comandi + foto e muscoli) quando accanto alla barra laterale c'è posto per entrambe (iPhone Fold aperto)
  const wide = useMediaQuery('(min-width: 900px)') && !dual;
  const xl = useMediaQuery('(min-width: 1280px)') && !dual;
  const [leftPane, setLeftPane] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setLeftPane(dual ? document.getElementById('pane-left') : null);
  }, [dual]);
  // tema Caselle: riquadro in alto con carico, recupero e scheda di oggi; giorno, settimana ed esercizi in un pannello
  const cells = useCells();
  const sidebar = useMediaQuery('(min-width: 44rem) and (min-height: 30rem)');
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setHeaderSlot(cells && !sidebar && visible ? document.getElementById('header-slot') : null);
  }, [cells, sidebar, visible]);
  const panel = useRef<CellPanelHandle>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [record, setRecord] = useState<CellRecord | null>(null);
  useEffect(() => {
    if (!record) return;
    const timer = setTimeout(() => setRecord(null), 2300);
    return () => clearTimeout(timer);
  }, [record]);

  // giorno bonus: esercizi saltati nei giorni precedenti della settimana (compare solo se ce ne sono)
  const bonus = useMemo(() => computeBonusDay(program, sessions), [program, sessions]);
  const days = useMemo(() => (bonus ? [...program.days, bonus.day] : program.days), [program.days, bonus]);
  const doneBefore = (dayId: string) => (dayId === BONUS_DAY_ID && bonus ? bonus.doneBefore : undefined);

  const [draft, setDraft] = useState<WorkoutDraft | null>(() => {
    const saved = loadDraft();
    return saved && days.some((d) => d.id === saved.dayId) ? saved : null;
  });
  const [pendingSwitch, setPendingSwitch] = useState<{ dayId: string; week: number } | null>(null);
  const [rest, setRest] = useState<{ key: number; seconds: number; endAt: number } | null>(null);
  const [finishOpen, setFinishOpen] = useState(false);
  const [hrOpen, setHrOpen] = useState(false);
  const [hr, setHr] = useState<HeartRateConnection | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);
  const [swapOpen, setSwapOpen] = useState(false);

  // Prima apertura: prepara l'allenamento suggerito
  useEffect(() => {
    if (draft || program.days.length === 0) return;
    const next = suggestNext(program, sessions);
    const day = program.days.find((d) => d.id === next.dayId) ?? program.days[0];
    setDraft(buildDraft(day, Math.min(next.week, program.totalWeeks), sessions));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, program]);

  useEffect(() => {
    if (!draft) return;
    if (draft.run) saveDraft(draft);
    else setDraft((d) => (d && !d.run ? { ...d, run: newId('w') } : d));
  }, [draft]);

  // Le misure del cardio vanno nella bozza
  const hrRef = useRef(setDraft);
  hrRef.current = setDraft;
  const onBpm = (v: number) => {
    setBpm(v);
    if (v <= 0) return;
    hrRef.current((d) => (d && d.startedAt ? { ...d, hr: { sum: d.hr.sum + v, count: d.hr.count + 1, max: Math.max(d.hr.max, v) } } : d));
  };

  useEffect(() => {
    return () => hr?.disconnect();
  }, [hr]);

  const day: ProgramDay | undefined = days.find((d) => d.id === draft?.dayId) ?? program.days[0];

  // Se la scheda cambia (esercizi aggiunti o tolti) allinea la bozza
  useEffect(() => {
    if (!draft || !day) return;
    const missing = day.exercises.filter((e) => !draft.sets[e.id]);
    if (!missing.length) return;
    const fresh = buildDraft(day, draft.week, sessions, doneBefore(day.id));
    setDraft((d) => (d ? { ...d, sets: { ...fresh.sets, ...d.sets } } : d));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  /** una riga di caselle per esercizio (tema Caselle) */
  const cellGroups = useMemo(() => (day?.exercises ?? []).map((e) => (draft?.sets[e.id] ?? []).map((x) => x.completed)), [draft?.sets, day]);

  const totals = useMemo(() => {
    const all = Object.entries(draft?.sets ?? {}).filter(([id]) => day?.exercises.some((e) => e.id === id));
    const done = all.flatMap(([, l]) => l).filter((s) => s.completed);
    // per lato: una serie è fatta quando sono fatti entrambi i lati
    const total = all.reduce((t, [, l]) => t + logicalSetCount(l), 0);
    const doneCount = all.reduce((t, [, l]) => {
      const idx = logicalIndexes(l);
      const open = new Set(idx.filter((_, i) => !l[i].completed));
      return t + new Set(idx).size - open.size;
    }, 0);
    return { total, done: doneCount, anyDone: done.length > 0, volume: volumeOf(done) };
  }, [draft, day]);

  /** Salva l'allenamento e prepara il prossimo. */
  const finish = (draft: WorkoutDraft, day: ProgramDay, endedAt: number) => {
    // nel bonus le serie continuano la numerazione di quelle già fatte in settimana (foglio del coach)
    const offset = doneBefore(day.id) ?? {};
    const startedAt = draft.startedAt ?? endedAt;
    const entries = day.exercises.flatMap((ex) => {
      const list = draft.sets[ex.id] ?? [];
      // i due lati della stessa serie hanno lo stesso numero di serie
      const idx = logicalIndexes(list);
      const done = withSwap(ex, draft.swaps);
      return list
        .map((s, i) => ({ s, i }))
        .filter(({ s }) => s.completed)
        .map(({ s, i }) => ({
          exerciseId: done.id, exerciseName: done.name, setIndex: idx[i] + (offset[ex.id] ?? 0), weightKg: s.weightKg, reps: s.reps,
          ...(s.durationSec ? { durationSec: s.durationSec } : {}),
          ...(s.distanceM ? { distanceM: s.distanceM } : {}),
          ...(s.side ? { side: s.side } : {}),
          ...(s.drops?.length ? { drops: s.drops.map((x) => ({ weightKg: x.weightKg, reps: x.reps })) } : {}),
          ...(done.id !== ex.id ? { replaces: ex.id } : {})
        }));
    });
    const notes = sessionNotes(day.exercises.map((ex) => {
      const done = withSwap(ex, draft.swaps);
      return { exerciseId: done.id, exerciseName: done.name, text: draft.notes?.[ex.id] ?? '' };
    }));
    const blockResults = Object.values(draft.blockResults ?? {}).filter((b) => (day.blocks ?? []).some((x) => x.id === b.blockId));
    const session: WorkoutSession = {
      id: newId('s'),
      date: todayISO(new Date(endedAt)),
      startedAt,
      endedAt,
      dayId: day.id,
      dayTitle: day.title,
      weekNumber: draft.week,
      durationMinutes: Math.max(1, Math.round((endedAt - startedAt) / 60000)),
      totalVolumeKg: volumeOf(entries),
      sets: entries,
      ...(blockResults.length ? { blockResults } : {}),
      ...(notes.length ? { notes } : {}),
      avgBpm: draft.hr.count ? Math.round(draft.hr.sum / draft.hr.count) : undefined,
      maxBpm: draft.hr.max || undefined,
      sheetsSynced: false,
      fromSheet: !!program.source
    };
    onFinish(session);
    clearDraft();
    setRest(null);
    setFinishOpen(false);
    const next = suggestNext(program, [session, ...sessions]);
    const nextDay = program.days.find((d) => d.id === next.dayId) ?? program.days[0];
    setDraft(buildDraft(nextDay, next.week, [session, ...sessions]));
  };

  // Notifica dell'allenamento in corso e orologio (app Android). La notifica compare dalla prima serie completata,
  // l'orologio mostra già l'allenamento pronto.
  const feedback = useSyncExternalStore(subscribeFeedback, getFeedback);
  // ora di fine dopo +30 s / −15 s; vale solo per il recupero (key) a cui si riferisce
  const [moved, setMoved] = useState<{ key: number; endAt: number } | null>(null);
  const restEndAt = !rest ? 0 : moved?.key === rest.key ? moved.endAt : rest.endAt;
  useEffect(() => {
    if (!draft || !day?.exercises.length) {
      void clearWorkoutNotice();
      return;
    }
    if (!draft.run) return;
    void showWorkoutNotice(workoutModel({
      day, draft, restEndAt, restSec: rest?.seconds ?? 0,
      alert: feedback.sound || feedback.vibration, watchHr: !!hr?.watch
    }));
  }, [draft, day, rest, restEndAt, feedback, hr]);

  // Comandi arrivati dalla notifica o dall'orologio, anche mentre l'app era chiusa
  const consent = useHealthConsent();
  const live = useRef({ draft, day, hr });
  live.current = { draft, day, hr };
  useEffect(() => {
    const drain = async () => {
      const { commands, hr: beat } = await pendingRemote();
      const now = live.current;
      if (!now.draft || !now.day) return;
      const target = now.day;
      if (commands.length) {
        const result = applyCommands(now.draft, target, commands);
        setDraft((d) => (d ? applyCommands(d, target, commands).draft : d));
        if (result.rest) setRest(restFrom(result.rest));
      }
      if (beat && now.hr?.watch && beat.run === now.draft.run) {
        setBpm(beat.bpm || null);
        setDraft((d) => (d && beat.count > d.hr.count ? { ...d, hr: { sum: beat.sum, count: beat.count, max: beat.max } } : d));
      }
    };
    void drain();
    const onVisible = () => { if (document.visibilityState === 'visible') void drain(); };
    document.addEventListener('visibilitychange', onVisible);
    const off = onWorkoutRemote(() => void drain());
    return () => { off(); document.removeEventListener('visibilitychange', onVisible); };
    // si rilegge quando la bozza è pronta o cambia allenamento
  }, [draft?.run]);

  // Battito dall'orologio: scelto una volta, vale per i prossimi allenamenti finché non lo si spegne
  useEffect(() => {
    if (!hr && consent.valid && isWatchHeartRateOn()) setHr(watchHeartRate());
    if (hr?.watch && !consent.valid) setHr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consent.valid]);

  // «Termina» toccato sull'orologio
  const finishing = useRef('');
  useEffect(() => {
    if (!draft?.finishAt || !draft.run || !day || finishing.current === draft.run) return;
    finishing.current = draft.run;
    finish(draft, day, draft.finishAt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  // Non disturbare (Ferro Plus, app Android): dalla prima serie a Concludi
  const startedAt = draft?.startedAt ?? null;
  const dndProfile = day ? profileForDay(day) : 'pesi';
  useEffect(() => {
    setWorkoutDnd(startedAt ? { profile: dndProfile, startedAt } : null);
  }, [startedAt, dndProfile]);

  if (!program.days.length || !day) {
    return (
      <EmptyState title={t('La scheda è vuota')} action={<Button variant="primary" onClick={onEditProgram}>{t('Apri la scheda')}</Button>}>
        {t('Aggiungi almeno un giorno con un esercizio per iniziare ad allenarti.')}
      </EmptyState>
    );
  }
  if (!draft) return null;
  if (!day.exercises.length) {
    return (
      <EmptyState title={t('{day} non ha esercizi', { day: day.title })} action={<Button variant="primary" onClick={onEditProgram}>{t('Aggiungi esercizi')}</Button>} />
    );
  }

  const exIndex = Math.min(draft.exIndex, day.exercises.length - 1);
  const exercise = day.exercises[exIndex];
  const sets = draft.sets[exercise.id] ?? [];
  const setIndex = Math.min(draft.setIndex, Math.max(0, sets.length - 1));
  // carico × ripetizioni, tenuta, cardio, nuoto, blocco o testo: decide la schermata, i record e il recupero
  const plan = planFor(exercise, draft.week);
  const block = exercise.blockId ? day.blocks?.find((b) => b.id === exercise.blockId) : undefined;
  // esercizio sostituito al volo: si mostra e si salva quello nuovo, le serie restano al posto di quello della scheda
  const swap = draft.swaps?.[exercise.id];
  const shown = withSwap(exercise, draft.swaps);
  // nell'elenco resta l'id della scheda (le serie sono salvate lì), cambia solo il nome
  const shownExercises = day.exercises.map((e) => (draft.swaps?.[e.id] ? { ...e, name: draft.swaps[e.id].name } : e));

  const select = (dayId: string, week: number) => {
    // il bonus usa la settimana del programma degli allenamenti di questa settimana
    if (dayId === BONUS_DAY_ID && bonus && draft.dayId !== BONUS_DAY_ID) week = bonus.week;
    if (dayId === draft.dayId && week === draft.week) return;
    if (draftHasProgress(draft)) setPendingSwitch({ dayId, week });
    else switchTo(dayId, week);
  };
  const switchTo = (dayId: string, week: number) => {
    const target = days.find((d) => d.id === dayId) ?? day;
    setDraft(buildDraft(target, week, sessions, doneBefore(target.id)));
    setRest(null);
    setPendingSwitch(null);
  };

  const goTo = (i: number) => setDraft((d) => (d ? { ...d, exIndex: i, setIndex: firstOpen(d.sets[day.exercises[i].id] ?? []) } : d));

  const updateSet = (i: number, patch: Partial<SetLog>) =>
    setDraft((d) => (d ? patchSet(d, exercise.id, i, patch) : d));

  const addSet = () =>
    setDraft((d) => {
      if (!d) return d;
      const list = d.sets[exercise.id] ?? [];
      const { drops: _drops, ...last } = list[list.length - 1] ?? { weightKg: 20, reps: 10, completed: false };
      // per lato: una serie nuova è una coppia sinistro + destro
      const added = isUnilateral(list) ? [{ ...last, side: 'sx' as const, completed: false }, { ...last, side: 'dx' as const, completed: false }] : [{ ...last, completed: false }];
      return { ...d, sets: { ...d.sets, [exercise.id]: [...list, ...added] }, setIndex: list.length };
    });

  const toggleSides = () =>
    setDraft((d) => {
      if (!d) return d;
      const list = d.sets[exercise.id] ?? [];
      const next = isUnilateral(list) ? mergeSides(list) : splitSides(list);
      return { ...d, sets: { ...d.sets, [exercise.id]: next }, setIndex: firstOpen(next) };
    });

  const setNote = (text: string) => setDraft((d) => (d ? { ...d, notes: { ...d.notes, [exercise.id]: text } } : d));

  /** Sostituisce (o rimette) l'esercizio: le serie da fare prendono i carichi dell'ultima volta del nuovo esercizio. */
  const applySwap = (next: ExerciseSwap | null) =>
    setDraft((d) => {
      if (!d) return d;
      const target = next ? { id: next.id, name: next.name } : exercise;
      const lastAll = lastSetsFor(sessions, target.id, target.name);
      const last = lastAll.filter((x, i) => !(x.side === 'dx' && lastAll[i - 1]?.side === 'sx'));
      const list = d.sets[exercise.id] ?? [];
      const idx = logicalIndexes(list);
      const sets = list.map((s, i) => {
        if (s.completed) return s;
        const { drops: _drops, ...rest } = s;
        return { ...rest, weightKg: last[idx[i]]?.weightKg ?? last[last.length - 1]?.weightKg ?? s.weightKg };
      });
      const swaps = { ...d.swaps };
      if (next) swaps[exercise.id] = next;
      else delete swaps[exercise.id];
      return { ...d, swaps, sets: { ...d.sets, [exercise.id]: sets } };
    });
  const pickSwap = (o: SwapOption) => {
    if (normalize(o.name) === normalize(exercise.name)) return applySwap(null);
    applySwap({ id: o.id ?? substituteId(o.name), name: o.name, libraryId: o.libraryId ?? (library.length ? suggestLibraryId(o.name, library) : undefined) });
  };

  const complete = () => {
    unlockAudio();
    askWorkoutNotice();
    const current = sets[setIndex];
    if (!current) return;
    const wasDone = current.completed;
    const isRecord = !wasDone && plan.kind === 'carico' && isPersonalRecord(sessions, shown.id, shown.name, current.weightKg, current.reps);
    if (isRecord && cells) setRecord({ key: Date.now(), weightKg: current.weightKg, reps: current.reps });
    else if (isRecord) toast(t('Record su {name}: {load} × {reps}', { name: shown.name, load: `${formatLoad(current.weightKg)}\u00a0kg`, reps: current.reps }), 'record');
    sound.setDone();
    haptic(isRecord ? 'record' : 'setDone');
    setDraft((d) => (d ? completeSet(d, day, exIndex, setIndex, Date.now()) : d));
    const withRest = plan.kind === 'carico' || plan.kind === 'tenuta';
    if (!wasDone && withRest && exercise.restTimeSec > 0) {
      const now = Date.now();
      const endAt = now + exercise.restTimeSec * 1000;
      setRest({ key: now, seconds: exercise.restTimeSec, endAt });
      // dentro il tocco, se no Safari non fa partire l'audio
      if (lockAlarmEnabled()) armLockAlarm(endAt);
    }
  };

  const weekOptions = Array.from({ length: program.totalWeeks }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
  const libraryEx = shown.libraryId ? byId.get(shown.libraryId) : undefined;
  const lastTime = lastSetsFor(sessions, shown.id, shown.name);
  // carico proposto: solo prima di iniziare l'esercizio, mai su un sostituto o nel giorno bonus
  const proposal = !swap && day.id !== BONUS_DAY_ID && !sets.some((s) => s.completed) ? proposeLoad(exercise, draft.week, sessions, getWeightStep(exercise.name)) : null;
  const loadsOf = (list: number[]) => logicalIndexes(sets).map((n) => list[Math.min(n, list.length - 1)]);
  const sameLoads = (list: number[]) => loadsOf(list).every((kg, i) => kg === sets[i].weightKg);
  const applyLoads = (list: number[]) => setDraft((d) => (d ? { ...d, sets: { ...d.sets, [exercise.id]: sets.map((s, i) => ({ ...s, weightKg: loadsOf(list)[i] })) } } : d));
  const applied = !!proposal && sameLoads(proposal.to);
  // nel tema Caselle i tasti del recupero occupano già una riga: la proposta torna quando il recupero si chiude,
  // altrimenti «Completa serie» coprirebbe la striscia del carico
  const proposalSlot = proposal && !(cells && rest) && (applied || sameLoads(proposal.from)) ? (
    <LoadProposalCard key={`carico|${exercise.id}`} proposal={proposal} applied={applied} onApply={() => applyLoads(proposal.to)} onUndo={() => applyLoads(proposal.from)} />
  ) : undefined;
  const noteSlot = (
    <>
      <ExerciseNote
        key={`${exercise.id}|${shown.id}`}
        exerciseName={shown.name}
        lastNote={lastNoteFor(sessions, shown.id, shown.name)}
        value={draft.notes?.[exercise.id] ?? ''}
        onChange={setNote}
      />
      {plus && plan.kind === 'carico' && <Metronome key={`metronomo|${shown.name}`} exerciseName={shown.name} setKey={`${setIndex}|${sets[setIndex]?.completed}`} />}
    </>
  );
  const canSwap = !exercise.blockId && day.id !== BONUS_DAY_ID && !sets.some((s) => s.completed);

  const logger = {
    holds: plan.kind === 'tenuta',
    description: plan.kind === 'tenuta' ? describePlan(plan) : undefined,
    exercise: shown,
    week: draft.week,
    sets,
    setIndex,
    lastTime,
    position: t('{n} di {total}', { n: exIndex + 1, total: day.exercises.length }),
    onSelectSet: (i: number) => setDraft((d) => (d ? { ...d, setIndex: i } : d)),
    onChange: updateSet,
    onComplete: complete,
    onAddSet: addSet,
    onPrev: exIndex > 0 ? () => goTo(exIndex - 1) : undefined,
    onNext: exIndex < day.exercises.length - 1 ? () => goTo(exIndex + 1) : undefined,
    onToggleSides: plan.kind === 'carico' ? toggleSides : undefined,
    noteSlot,
    proposalSlot,
    platesSlot: plan.kind === 'carico' && sets[setIndex] && usesBarbell(shown.name, libraryEx) && !exercisePrescription(shown, draft.week).load?.perSide ? (
      <PlatesCard key={`dischi|${shown.name}`} exerciseName={shown.name} kg={sets[setIndex].weightKg} coachWarmup={shown.warmupNote} ez={libraryEx?.equipment === 'e-z curl bar'} />
    ) : undefined,
    onSwap: canSwap ? () => setSwapOpen(true) : undefined,
    swappedFrom: swap ? exercise.name : undefined,
    onUndoSwap: swap && !sets.some((s) => s.completed) ? () => applySwap(null) : undefined
  };
  const dayPicker = <Segmented label={t('Giorno')} value={draft.dayId} onChange={(id) => select(id, draft.week)} options={days.map((d) => ({ value: d.id, label: d.title }))} />;
  const weekPicker = <Segmented label={t('Settimana')} value={draft.week} onChange={(w) => select(draft.dayId, w)} options={weekOptions} />;
  const restTimer = rest ? (
    <RestTimer controlsOnly={cells} startKey={rest.key} seconds={rest.seconds} until={rest.endAt} onEnd={(endAt) => setMoved({ key: rest.key, endAt })} onClose={() => setRest(null)} />
  ) : undefined;

  return (
    <div className={cells ? `space-y-3 pb-4 ${sidebar ? '' : '-mt-3'}` : 'space-y-4 pb-28 sm:space-y-5 side:pb-24'}>
      {/* Giorno, settimana, cardio */}
      {!cells && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-2">
          <h1 className="sr-only">{t('Allenamento')}</h1>
          {dayPicker}
          {day.subtitle && <p className={day.id === BONUS_DAY_ID ? 'text-sm text-muted' : 'hidden text-sm text-muted sm:block'}>{day.subtitle}</p>}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
            <span className="shrink-0 text-sm text-muted">{t('Sett.')}</span>
            {weekPicker}
          </div>
          <button
            type="button"
            onClick={() => setHrOpen(true)}
            className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[15px] font-semibold ${hr ? 'border-stop/50 text-chalk' : 'border-line text-muted hover:text-chalk'}`}
            aria-label={hr ? t('Frequenza cardiaca {bpm} battiti al minuto', { bpm: bpm ?? '' }) : t('Collega sensore cardio')}
          >
            <Heart className={`h-4 w-4 ${hr ? 'text-stop' : ''}`} />
            {hr ? <span className="tabular-nums">{bpm ?? '–'}</span> : <span className="hidden sm:inline">{t('Battito')}</span>}
          </button>
        </div>
      </div>}

      {cells && (() => {
        const bar = (
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setPlanOpen(true)} className="key inline-flex h-11 min-w-0 flex-1 items-center gap-1.5 px-4 text-[15px]" aria-label={t('Cambia giorno, settimana o esercizio')}>
              <span className="min-w-0 text-left leading-tight">
                <span className="block truncate">{day.title}</span>
                <span className="block truncate text-xs font-medium text-muted">{t('Sett.')} {draft.week}</span>
              </span>
              <ChevronDown className="ml-auto h-4 w-4 shrink-0 max-[379px]:hidden" />
            </button>
            <button
              type="button"
              onClick={() => setHrOpen(true)}
              className={`key inline-flex h-11 shrink-0 items-center justify-center gap-1 text-[15px] tabular-nums ${hr ? 'px-3' : 'w-11'}`}
              aria-label={hr ? t('Frequenza cardiaca {bpm} battiti al minuto', { bpm: bpm ?? '' }) : t('Collega sensore cardio')}
            >
              <Heart className={hr ? 'h-4 w-4 text-stop' : 'h-5 w-5'} />{hr && (bpm ?? '–')}
            </button>
            {totals.anyDone && <Button variant="success" onClick={() => setFinishOpen(true)}>{t('Concludi')}</Button>}
          </div>
        );
        return headerSlot ? createPortal(bar, headerSlot) : bar;
      })()}
      {cells && (
        <CellPanel
          ref={panel}
          value={panelValue(plan, sets[setIndex])}
          caption={plan.kind === 'carico' || plan.kind === 'tenuta' ? t('Carico in kg, {serie}', { serie: setLabel(sets, setIndex, true) }) : describePlan(plan) || shown.name}
          short={plan.kind === 'carico' || plan.kind === 'tenuta' ? setLabel(sets, setIndex) : t('{n} di {total}', { n: exIndex + 1, total: day.exercises.length })}
          exerciseName={shown.name}
          groups={cellGroups}
          activeGroup={exIndex}
          activeCell={setIndex}
          done={totals.done}
          total={totals.total}
          rest={rest && { key: rest.key, endAt: restEndAt, total: Math.max(rest.seconds, (restEndAt - rest.key) / 1000) }}
          record={record}
        />
      )}
      {cells && restTimer}

      {!xl && !cells && <ExerciseList layout="row" exercises={shownExercises} sets={draft.sets} activeIndex={exIndex} onSelect={goTo} />}

      <div className={`grid gap-6 ${xl ? 'grid-cols-[15rem_minmax(0,1fr)_22rem]' : wide ? 'grid-cols-[minmax(0,1fr)_minmax(0,16rem)] lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]' : 'grid-cols-1'}`}>
        {xl && <ExerciseList layout="column" exercises={shownExercises} sets={draft.sets} activeIndex={exIndex} onSelect={goTo} />}
        {plan.kind === 'carico' || plan.kind === 'tenuta' ? (
          cells ? <CellSetLogger {...logger} resting={!!rest} onLiveLoad={(kg) => panel.current?.live(kg)} /> : <SetLogger {...logger} restSlot={restTimer} />
        ) : (
          <ActivityLogger
            exercise={exercise}
            week={draft.week}
            plan={plan}
            set={sets[0]}
            lastTime={lastTime}
            position={t('{n} di {total}', { n: exIndex + 1, total: day.exercises.length })}
            onChange={(patch) => updateSet(0, patch)}
            noteSlot={noteSlot}
            onComplete={complete}
            onPrev={exIndex > 0 ? () => goTo(exIndex - 1) : undefined}
            onNext={exIndex < day.exercises.length - 1 ? () => goTo(exIndex + 1) : undefined}
            blockSlot={block ? (
              <BlockResultCard
                block={block}
                result={draft.blockResults?.[block.id]}
                onChange={(res) => setDraft((d) => (d ? { ...d, startedAt: d.startedAt ?? Date.now(), blockResults: { ...d.blockResults, [block.id]: res } } : d))}
              />
            ) : undefined}
          />
        )}
        {(() => {
          const aside = <ExerciseAside exercise={libraryEx} name={shown.name} collapsible={!wide && !leftPane} onLink={onLinkExercise && !swap ? ((id) => onLinkExercise(exercise.name, id, exercise.libraryId)) : undefined} />;
          return leftPane ? createPortal(aside, leftPane) : aside;
        })()}
      </div>

      {/* Barra di fine allenamento */}
      {!cells && <div className="px-safe dual-fixed-right fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4rem)] z-30 border-t border-line bg-ink side:bottom-0 side:left-56 side:pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:px-6 lg:px-8">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-muted">{t('{done} di {total} serie', { done: totals.done, total: totals.total })}</p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
              <div className="spring-move h-full origin-left bg-go" style={{ transform: `scaleX(${totals.total ? totals.done / totals.total : 0})` }} />
            </div>
          </div>
          <Button variant={totals.anyDone ? 'success' : 'secondary'} disabled={!totals.anyDone} onClick={() => setFinishOpen(true)}>
            {t('Concludi')}
          </Button>
        </div>
      </div>}

      <Sheet open={cells && planOpen} onClose={() => setPlanOpen(false)} title={t('Allenamento')}>
        <div className="space-y-4">
          <div className="space-y-1.5"><p className="text-sm text-muted">{t('Giorno')}</p>{dayPicker}{day.subtitle && <p className="text-sm text-muted">{day.subtitle}</p>}</div>
          <div className="space-y-1.5"><p className="text-sm text-muted">{t('Settimana')}</p>{weekPicker}</div>
          <ExerciseList layout="column" exercises={shownExercises} sets={draft.sets} activeIndex={exIndex} onSelect={(i) => { goTo(i); setPlanOpen(false); }} />
        </div>
      </Sheet>

      <SwapPicker
        open={swapOpen}
        onClose={() => setSwapOpen(false)}
        original={exercise.name}
        originalId={exercise.libraryId}
        library={library}
        day={day}
        options={swapOpen ? [...(swap ? [{ id: exercise.id, name: exercise.name, libraryId: exercise.libraryId, hint: t('In scheda') }] : []), ...swapOptions(program, day, sessions)] : []}
        onPick={pickSwap}
      />

      <HeartRateSheet
        open={hrOpen}
        onClose={() => setHrOpen(false)}
        bpm={bpm}
        connection={hr}
        onWatch={() => { setWatchHeartRate(true); setHr(watchHeartRate()); }}
        onConnected={(c) => { setHr(c); toast(t('Collegato a {name}', { name: c.deviceName })); }}
        onBpm={onBpm}
        onDisconnected={() => { if (live.current.hr?.watch) setWatchHeartRate(false); setHr(null); setBpm(null); }}
      />

      <Sheet
        open={finishOpen}
        onClose={() => setFinishOpen(false)}
        title={t('Concludi allenamento')}
        footer={
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setFinishOpen(false)}>{t('Continua')}</Button>
            <Button className="flex-1" variant="success" onClick={() => finish(draft, day, Date.now())}>{t('Salva allenamento')}</Button>
          </div>
        }
      >
        <dl className="grid grid-cols-3 gap-3">
          {[
            [t('Serie'), `${totals.done}/${totals.total}`],
            [t('Volume'), `${formatKg(totals.volume)} kg`],
            [t('Durata'), draft.startedAt ? `${Math.max(1, Math.round((Date.now() - draft.startedAt) / 60000))} min` : '—']
          ].map(([k, v]) => (
            <div key={k} className="rounded-2xl bg-ink px-2.5 py-3">
              <dt className="text-sm text-muted">{k}</dt>
              <dd className="num whitespace-nowrap font-display text-xl font-bold">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-[15px] text-muted">
          {t('{day}, settimana {week}. Le serie non completate non vengono salvate.', { day: day.title, week: draft.week })}
        </p>
        <Button variant="ghost" className="mt-3 text-stop" onClick={() => { clearDraft(); setFinishOpen(false); switchTo(day.id, draft.week); }}>
          {t('Annulla allenamento senza salvare')}
        </Button>
      </Sheet>

      <Sheet
        open={!!pendingSwitch}
        onClose={() => setPendingSwitch(null)}
        title={t('Cambiare allenamento?')}
        footer={
          <div className="flex gap-2">
            <Button className="flex-1" onClick={() => setPendingSwitch(null)}>{t('Resta qui')}</Button>
            <Button className="flex-1" variant="danger" onClick={() => pendingSwitch && switchTo(pendingSwitch.dayId, pendingSwitch.week)}>{t('Cambia e scarta')}</Button>
          </div>
        }
      >
        <p className="text-[15px] text-muted">{t('Hai già completato {n} serie. Se cambi giorno o settimana le perdi. Per tenerle, prima tocca Concludi.', { n: totals.done })}</p>
      </Sheet>
    </div>
  );
}

/** Recupero deciso dalla notifica o dall'orologio; null se è già finito o saltato. */
const restFrom = (r: RestChange) => (r.endAt > Date.now() ? { key: Date.now(), seconds: r.seconds, endAt: r.endAt } : null);

/** Il numero grande del tema Caselle: carico, secondi della tenuta, durata o distanza. */
function panelValue(plan: ActivityPlan, set: SetLog | undefined): string {
  if (!set) return '-';
  if (plan.kind === 'carico' || (plan.kind === 'tenuta' && set.weightKg)) return cellNumber(set.weightKg);
  if (plan.kind === 'tenuta') return String(set.durationSec ?? 0);
  if (set.durationSec) return cellClock(set.durationSec);
  if (set.distanceM) return plan.kind === 'nuoto' ? String(set.distanceM) : cellNumber(set.distanceM / 1000);
  return '-';
}
