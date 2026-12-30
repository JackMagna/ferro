import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, deleteDoc, deleteField, doc, getDoc, onSnapshot, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../services/firebase';
import { t } from '../lib/i18n';
import type { DietPlan, FoodEntry, Measurement, SavedMeal, WaterLog, WorkoutProgram, WorkoutSession } from '../types';
import { normalizeDietPlan, normalizeMeal, normalizeMeasurement, normalizeProgram, normalizeSavedMeals, normalizeSession, normalizeWater } from '../services/normalize';
import { clearLocalData, hasLocalActivity, loadLocalData, saveLocalData, type LocalData } from '../services/localStore';
import { clearLocalConsent, normalizeConsent, readLocalConsent, writeLocalConsent, type HealthConsent } from '../lib/consent';
import { normalizeGrants, normalizeProposals, type AssistantGrant, type Proposal } from '../lib/assistant';
import { EMPTY_PHOTOS, normalizePhotos, type PhotoShare } from '../lib/photos';

export interface AppData {
  ready: boolean;
  program: WorkoutProgram;
  sessions: WorkoutSession[];
  measurements: Measurement[];
  meals: FoodEntry[];
  dietPlan: DietPlan | null;
  spreadsheetId: string;
  savedMeals: SavedMeal[];
  water: WaterLog;
  /** consenso ai dati sulla salute: non va nel backup e non si importa da file */
  consent: HealthConsent | null;
  /** foto per il coach (solo con account): non vanno nel backup */
  photos: PhotoShare;
  /** collegamento con gli assistenti (solo con account), scritto dal server del sito: non va nel backup */
  assistants: AssistantGrant[];
  proposals: Proposal[];
  /** la scheda sostituita da una preparata da un assistente, per riprenderla */
  previousProgram: WorkoutProgram | null;
}

/** I campi che esistono solo con l'account: non vanno nel backup e non si importano da file. */
export type CloudOnly = 'consent' | 'photos' | 'assistants' | 'proposals' | 'previousProgram';
const NO_CLOUD = { photos: EMPTY_PHOTOS, assistants: [], proposals: [], previousProgram: null };

export interface AppDataActions {
  saveProgram(p: WorkoutProgram): void;
  addSession(s: WorkoutSession): void;
  updateSession(id: string, patch: Partial<WorkoutSession>): void;
  deleteSession(id: string): void;
  /** molte sedute insieme (storico importato da Strong o Hevy), a gruppi di 450 scritture */
  addSessions(list: WorkoutSession[]): Promise<void>;
  deleteSessions(ids: string[]): Promise<void>;
  addMeasurement(m: Measurement): void;
  updateMeasurement(id: string, patch: Partial<Measurement>): void;
  deleteMeasurement(id: string): void;
  addMeal(m: FoodEntry): void;
  updateMeal(id: string, patch: Partial<FoodEntry>): void;
  deleteMeal(id: string): void;
  saveDietPlan(plan: DietPlan | null): void;
  saveSavedMeals(list: SavedMeal[]): void;
  /** millilitri bevuti nel giorno (0 = cancella) */
  setWater(date: string, ml: number): void;
  setSpreadsheetId(id: string): void;
  saveHealthConsent(c: HealthConsent | null): void;
  /** null = cancella tutto, consenso compreso */
  savePhotos(p: PhotoShare | null): void;
  importAll(data: Omit<AppData, 'ready' | CloudOnly>): Promise<void>;
  /** toglie proposte degli assistenti, confermate o scartate */
  removeProposals(ids: string[]): void;
  revokeAssistant(id: string): void;
  /** sostituisce la scheda tenendo da parte quella attuale */
  swapProgram(next: WorkoutProgram): void;
}

const sortSessions = (a: WorkoutSession, b: WorkoutSession) => b.startedAt - a.startedAt;
const sortMeasurements = (a: Measurement, b: Measurement) => a.date.localeCompare(b.date);
const sortMeals = (a: FoodEntry, b: FoodEntry) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

/** Campi di un pasto che si possono svuotare dal modulo. */
const CLEARABLE = ['grams', 'kcalEstimated', 'proteinG', 'carbsG', 'fatG', 'fiberG', 'sugarG', 'saltG', 'notes', 'eatenAt'] as const;
/** Con `merge` Firestore lascia i campi `undefined` come stavano: quelli svuotati vanno cancellati, altrimenti tornano. */
const clearing = (patch: Partial<FoodEntry>) => ({
  ...patch,
  ...Object.fromEntries(CLEARABLE.filter((k) => k in patch && patch[k] === undefined).map((k) => [k, deleteField()]))
});

/**
 * Unica fonte dei dati dell'app.
 * - Con account Google: Firestore (con cache offline), condiviso tra dispositivi.
 * - Senza account: localStorage sul dispositivo.
 * Al primo accesso con Google, i dati locali vengono caricati nel cloud.
 */
export function useAppData(user: User | null, onError: (msg: string) => void): [AppData, AppDataActions] {
  const [data, setData] = useState<AppData>(() => ({ ready: false, ...loadLocalData(), consent: readLocalConsent(), ...NO_CLOUD }));
  const uid = user?.uid ?? null;
  // Di chi sono i dati in `data`. Appena l'accesso è riconosciuto restano per un disegno quelli senza account:
  // darli per pronti faceva comparire, sparire e ricomparire la prima schermata.
  const [owner, setOwner] = useState<string | null | undefined>(undefined);
  const errorRef = useRef(onError);
  errorRef.current = onError;
  const fail = useCallback((what: string) => (err: unknown) => {
    console.error(what, err);
    errorRef.current(`${what}: ${err instanceof Error ? err.message : t('errore sconosciuto')}`);
  }, []);

  /* ---------- Modalità ospite ---------- */
  useEffect(() => {
    if (uid) return;
    setData({ ready: true, ...loadLocalData(), consent: readLocalConsent(), ...NO_CLOUD });
    setOwner(null);
  }, [uid]);

  /* ---------- Modalità cloud ---------- */
  useEffect(() => {
    if (!uid) return;
    setData((d) => ({ ...d, ready: false }));
    setOwner(uid);
    const userRef = doc(db, 'users', uid);
    let cancelled = false;

    // Migrazione dei dati locali (anche quelli della versione precedente)
    (async () => {
      const local = loadLocalData();
      try {
        const snap = await getDoc(userRef);
        if (cancelled) return;
        const remote = snap.data();
        const needsProgram = !remote?.program;
        // il consenso dato senza account passa all'account, se lì non ce n'è già uno
        const localConsent = readLocalConsent();
        const moveConsent = !!localConsent && !normalizeConsent(remote?.consent?.health);
        if (needsProgram || hasLocalActivity(local) || moveConsent) {
          const batch = writeBatch(db);
          batch.set(
            userRef,
            {
              ...(needsProgram ? { program: local.program } : {}),
              ...(!remote?.dietPlan && local.dietPlan ? { dietPlan: local.dietPlan } : {}),
              ...(!remote?.spreadsheetId && local.spreadsheetId ? { spreadsheetId: local.spreadsheetId } : {}),
              ...(!remote?.savedMeals && local.savedMeals.length ? { savedMeals: local.savedMeals } : {}),
              ...(Object.keys(local.water).length ? { water: local.water } : {}),
              ...(moveConsent ? { consent: { health: localConsent } } : {}),
              updatedAt: new Date().toISOString()
            },
            { merge: true }
          );
          local.sessions.forEach((s) => batch.set(doc(db, 'users', uid, 'sessions', s.id), { ...s, userId: uid }));
          local.measurements.forEach((m) => batch.set(doc(db, 'users', uid, 'measurements', m.id), { ...m, userId: uid }));
          local.meals.forEach((m) => batch.set(doc(db, 'users', uid, 'meals', m.id), { ...m, userId: uid }));
          await batch.commit();
          clearLocalData();
        }
        if (localConsent) clearLocalConsent();
      } catch (err) {
        fail(t('Sincronizzazione iniziale non riuscita'))(err);
      }
    })();

    const unsubs = [
      onSnapshot(
        userRef,
        (snap) => {
          const d = snap.data();
          setData((prev) => ({
            ...prev,
            ready: true,
            program: d?.program ? normalizeProgram(d.program) : prev.program,
            dietPlan: normalizeDietPlan(d?.dietPlan),
            spreadsheetId: typeof d?.spreadsheetId === 'string' ? d.spreadsheetId : '',
            savedMeals: normalizeSavedMeals(d?.savedMeals),
            water: normalizeWater(d?.water),
            consent: normalizeConsent(d?.consent?.health),
            photos: normalizePhotos(d?.photos),
            assistants: normalizeGrants(d?.assistants),
            proposals: normalizeProposals(d?.proposals),
            previousProgram: d?.previousProgram ? normalizeProgram(d.previousProgram) : null
          }));
        },
        fail(t('Lettura del profilo non riuscita'))
      ),
      onSnapshot(
        collection(db, 'users', uid, 'sessions'),
        (snap) => {
          const sessions = snap.docs.map((d) => normalizeSession(d.data(), d.id)).sort(sortSessions);
          setData((prev) => ({ ...prev, sessions }));
        },
        fail(t('Lettura degli allenamenti non riuscita'))
      ),
      onSnapshot(
        collection(db, 'users', uid, 'measurements'),
        (snap) => {
          const measurements = snap.docs.map((d) => normalizeMeasurement(d.data(), d.id)).sort(sortMeasurements);
          setData((prev) => ({ ...prev, measurements }));
        },
        fail(t('Lettura delle misure non riuscita'))
      ),
      onSnapshot(
        collection(db, 'users', uid, 'meals'),
        (snap) => {
          const meals = snap.docs.map((d) => normalizeMeal(d.data(), d.id)).sort(sortMeals);
          setData((prev) => ({ ...prev, meals }));
        },
        fail(t('Lettura dei pasti non riuscita'))
      )
    ];
    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [uid, fail]);

  /* ---------- Azioni ----------
   * Le scritture su Firestore non vengono attese: con la cache offline la
   * promessa si risolve solo quando il server conferma, ma lo stato locale
   * si aggiorna subito tramite onSnapshot.
   */
  const updateLocal = useCallback((fn: (d: LocalData) => LocalData) => {
    setData((prev) => {
      const next = fn({
        program: prev.program, sessions: prev.sessions, measurements: prev.measurements, meals: prev.meals, dietPlan: prev.dietPlan,
        spreadsheetId: prev.spreadsheetId, savedMeals: prev.savedMeals, water: prev.water
      });
      saveLocalData(next);
      return { ...prev, ...next };
    });
  }, []);

  const actions: AppDataActions = {
    saveProgram(p) {
      const program = { ...p, updatedAt: new Date().toISOString() };
      if (uid) {
        void setDoc(doc(db, 'users', uid), { program, updatedAt: program.updatedAt }, { merge: true }).catch(fail(t('Salvataggio della scheda non riuscito')));
        setData((d) => ({ ...d, program }));
      } else updateLocal((d) => ({ ...d, program }));
    },
    addSession(s) {
      if (uid) void setDoc(doc(db, 'users', uid, 'sessions', s.id), { ...s, userId: uid }).catch(fail(t("Salvataggio dell'allenamento non riuscito")));
      else updateLocal((d) => ({ ...d, sessions: [s, ...d.sessions].sort(sortSessions) }));
    },
    updateSession(id, patch) {
      if (uid) void setDoc(doc(db, 'users', uid, 'sessions', id), { ...patch, userId: uid }, { merge: true }).catch(fail(t('Aggiornamento non riuscito')));
      else updateLocal((d) => ({ ...d, sessions: d.sessions.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
    },
    deleteSession(id) {
      if (uid) void deleteDoc(doc(db, 'users', uid, 'sessions', id)).catch(fail(t('Eliminazione non riuscita')));
      else updateLocal((d) => ({ ...d, sessions: d.sessions.filter((s) => s.id !== id) }));
    },
    async addSessions(list) {
      if (!list.length) return;
      if (uid) {
        // senza await: offline il commit aspetta il server, ma la cache locale (e la schermata) si aggiorna subito
        for (let i = 0; i < list.length; i += 450) {
          const batch = writeBatch(db);
          list.slice(i, i + 450).forEach((s) => batch.set(doc(db, 'users', uid, 'sessions', s.id), { ...s, userId: uid }));
          void batch.commit().catch(fail(t('Import degli allenamenti non riuscito')));
        }
      } else {
        const ids = new Set(list.map((s) => s.id));
        updateLocal((d) => ({ ...d, sessions: [...list, ...d.sessions.filter((s) => !ids.has(s.id))].sort(sortSessions) }));
      }
    },
    async deleteSessions(ids) {
      if (!ids.length) return;
      if (uid) {
        for (let i = 0; i < ids.length; i += 450) {
          const batch = writeBatch(db);
          ids.slice(i, i + 450).forEach((id) => batch.delete(doc(db, 'users', uid, 'sessions', id)));
          void batch.commit().catch(fail(t('Eliminazione non riuscita')));
        }
      } else {
        const gone = new Set(ids);
        updateLocal((d) => ({ ...d, sessions: d.sessions.filter((s) => !gone.has(s.id)) }));
      }
    },
    addMeasurement(input) {
      const m: Measurement = { fromSheet: false, ...input };
      if (uid) void setDoc(doc(db, 'users', uid, 'measurements', m.id), { ...m, userId: uid }).catch(fail(t('Salvataggio della misura non riuscito')));
      else updateLocal((d) => ({ ...d, measurements: [...d.measurements, m].sort(sortMeasurements) }));
    },
    updateMeasurement(id, patch) {
      if (uid) void setDoc(doc(db, 'users', uid, 'measurements', id), { ...patch, userId: uid }, { merge: true }).catch(fail(t('Aggiornamento non riuscito')));
      else updateLocal((d) => ({ ...d, measurements: d.measurements.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
    },
    deleteMeasurement(id) {
      if (uid) void deleteDoc(doc(db, 'users', uid, 'measurements', id)).catch(fail(t('Eliminazione non riuscita')));
      else updateLocal((d) => ({ ...d, measurements: d.measurements.filter((m) => m.id !== id) }));
    },
    addMeal(m) {
      if (uid) void setDoc(doc(db, 'users', uid, 'meals', m.id), { ...m, userId: uid }).catch(fail(t('Salvataggio del pasto non riuscito')));
      else updateLocal((d) => ({ ...d, meals: [...d.meals, m].sort(sortMeals) }));
    },
    updateMeal(id, patch) {
      if (uid) void setDoc(doc(db, 'users', uid, 'meals', id), { ...clearing(patch), userId: uid }, { merge: true }).catch(fail(t('Aggiornamento del pasto non riuscito')));
      else updateLocal((d) => ({ ...d, meals: d.meals.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
    },
    deleteMeal(id) {
      if (uid) void deleteDoc(doc(db, 'users', uid, 'meals', id)).catch(fail(t('Eliminazione non riuscita')));
      else updateLocal((d) => ({ ...d, meals: d.meals.filter((m) => m.id !== id) }));
    },
    saveDietPlan(plan) {
      const next = plan ? { ...plan, updatedAt: new Date().toISOString() } : null;
      if (uid) {
        void setDoc(doc(db, 'users', uid), { dietPlan: next }, { merge: true }).catch(fail(t('Salvataggio della dieta non riuscito')));
        setData((d) => ({ ...d, dietPlan: next }));
      } else updateLocal((d) => ({ ...d, dietPlan: next }));
    },
    saveSavedMeals(list) {
      if (uid) {
        void setDoc(doc(db, 'users', uid), { savedMeals: list }, { merge: true }).catch(fail(t('Salvataggio dei pasti salvati non riuscito')));
        setData((d) => ({ ...d, savedMeals: list }));
      } else updateLocal((d) => ({ ...d, savedMeals: list }));
    },
    setWater(date, ml) {
      const value = Math.max(0, Math.round(ml));
      const apply = (w: WaterLog): WaterLog => {
        const next = { ...w };
        if (value > 0) next[date] = value;
        else delete next[date];
        return next;
      };
      if (uid) {
        void setDoc(doc(db, 'users', uid), { water: { [date]: value > 0 ? value : deleteField() } }, { merge: true }).catch(fail(t("Salvataggio dell'acqua non riuscito")));
        setData((d) => ({ ...d, water: apply(d.water) }));
      } else updateLocal((d) => ({ ...d, water: apply(d.water) }));
    },
    setSpreadsheetId(id) {
      if (uid) void setDoc(doc(db, 'users', uid), { spreadsheetId: id }, { merge: true }).catch(fail(t('Salvataggio del foglio non riuscito')));
      else updateLocal((d) => ({ ...d, spreadsheetId: id }));
    },
    saveHealthConsent(c) {
      if (uid) {
        void setDoc(doc(db, 'users', uid), { consent: { health: c ?? deleteField() } }, { merge: true }).catch(fail(t('Salvataggio del consenso non riuscito')));
      } else if (c) writeLocalConsent(c);
      else clearLocalConsent();
      // senza consenso anche gli assistenti smettono di leggere i dati sulla salute, e un consenso nuovo non glieli ridà da solo
      const readers = c ? [] : data.assistants.filter((a) => a.health);
      if (uid && readers.length) {
        void setDoc(doc(db, 'users', uid), { assistants: Object.fromEntries(readers.map((a) => [a.id, { health: false }])) }, { merge: true }).catch(fail(t('Aggiornamento non riuscito')));
      }
      setData((d) => ({ ...d, consent: c }));
    },
    savePhotos(p) {
      if (!uid) return;
      // mergeFields sostituisce tutto il campo: così spariscono anche le voci tolte (es. il permesso revocato)
      void setDoc(doc(db, 'users', uid), { photos: p ?? deleteField() }, { mergeFields: ['photos'] }).catch(fail(t('Salvataggio delle foto non riuscito')));
      setData((d) => ({ ...d, photos: p ?? EMPTY_PHOTOS }));
    },
    removeProposals(ids) {
      if (!uid || !ids.length) return;
      void setDoc(doc(db, 'users', uid), { proposals: Object.fromEntries(ids.map((id) => [id, deleteField()])) }, { merge: true }).catch(fail(t('Aggiornamento non riuscito')));
      setData((d) => ({ ...d, proposals: d.proposals.filter((p) => !ids.includes(p.id)) }));
    },
    revokeAssistant(id) {
      if (!uid) return;
      void setDoc(doc(db, 'users', uid), { assistants: { [id]: deleteField() } }, { merge: true }).catch(fail(t('Aggiornamento non riuscito')));
      setData((d) => ({ ...d, assistants: d.assistants.filter((a) => a.id !== id) }));
    },
    swapProgram(next) {
      if (!uid) return;
      const program = { ...next, updatedAt: new Date().toISOString() };
      const previousProgram = data.program;
      // mergeFields sostituisce le due schede per intero: con merge resterebbe attaccato il foglio del coach di quella vecchia
      void setDoc(doc(db, 'users', uid), { program, previousProgram, updatedAt: program.updatedAt }, { mergeFields: ['program', 'previousProgram', 'updatedAt'] }).catch(fail(t('Salvataggio della scheda non riuscito')));
      setData((d) => ({ ...d, program, previousProgram }));
    },
    async importAll(incoming) {
      const program = normalizeProgram(incoming.program);
      const sessions = (incoming.sessions ?? []).map((s) => normalizeSession(s as never));
      const measurements = (incoming.measurements ?? []).map((m) => normalizeMeasurement(m as never));
      const meals = (incoming.meals ?? []).map((m) => normalizeMeal(m as never));
      const dietPlan = normalizeDietPlan(incoming.dietPlan);
      const savedMeals = normalizeSavedMeals(incoming.savedMeals);
      const water = normalizeWater(incoming.water);
      if (uid) {
        // i batch di Firestore accettano al massimo 500 scritture
        const writes: [string[], object][] = [
          [['users', uid], { program, dietPlan, spreadsheetId: incoming.spreadsheetId ?? '', savedMeals, water, updatedAt: new Date().toISOString() }],
          ...sessions.map((s): [string[], object] => [['users', uid, 'sessions', s.id], { ...s, userId: uid }]),
          ...measurements.map((m): [string[], object] => [['users', uid, 'measurements', m.id], { ...m, userId: uid }]),
          ...meals.map((m): [string[], object] => [['users', uid, 'meals', m.id], { ...m, userId: uid }])
        ];
        for (let i = 0; i < writes.length; i += 450) {
          const batch = writeBatch(db);
          writes.slice(i, i + 450).forEach(([path, value]) => {
            const [first, ...rest] = path;
            batch.set(doc(db, first, ...rest), value, { merge: true });
          });
          await batch.commit();
        }
      } else {
        updateLocal(() => ({ program, sessions: sessions.sort(sortSessions), measurements: measurements.sort(sortMeasurements), meals: meals.sort(sortMeals), dietPlan, spreadsheetId: incoming.spreadsheetId ?? '', savedMeals, water }));
      }
    }
  };

  const visible = useMemo(() => (data.ready && owner !== uid ? { ...data, ready: false } : data), [data, owner, uid]);
  return [visible, actions];
}
