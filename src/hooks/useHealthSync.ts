import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FoodEntry, Measurement, WorkoutSession } from '../types';
import type { AppDataActions } from './useAppData';
import type { HeartRateSummary } from '../lib/healthMath';
import { heartRateIsComplete, heartRateRetryDelay, sessionsWithoutHeartRate } from '../lib/autoHeartRate';
import { newId } from '../lib/ids';
import { watchSessions } from '../lib/watchImport';
import { bodyAlreadyThere, measurementsForHealthConnect, sessionInHealthConnect, sessionsForHealthConnect } from '../lib/healthTargets';
import { t } from '../lib/i18n';
import { readJSON, writeJSON } from '../lib/storage';

const HC_LOG_KEY = 'irontrack:hc-log';
interface HcLog { sentAt?: number; error?: string; errorAt?: number }
import {
  getHealthPrefs, getHealthSource, SOURCE_LABEL, setHealthPrefs, setHealthSource, subscribeHealth
} from '../services/health';
import * as hc from '../services/healthConnect';

interface Args {
  sessions: WorkoutSession[];
  measurements: Measurement[];
  meals: FoodEntry[];
  actions: AppDataActions;
  hasSheet: boolean;
  /** senza consenso ai dati sanitari non si invia niente a Health Connect */
  consented: boolean;
  notify: (message: string, kind?: 'success' | 'error') => void;
}

/**
 * Peso, massa grassa e frequenza cardiaca da Health Connect, che registra anche gli allenamenti (plugin nativo di Ferro).
 */
export function useHealthSync(args: Args) {
  const source = useSyncExternalStore(subscribeHealth, getHealthSource);
  const hcConnected = useSyncExternalStore(subscribeHealth, hc.isHealthConnectConnected);
  const autoLog = useSyncExternalStore(subscribeHealth, () => getHealthPrefs().autoLog);
  const autoMeals = useSyncExternalStore(subscribeHealth, () => getHealthPrefs().autoMeals);
  const autoHr = useSyncExternalStore(subscribeHealth, () => getHealthPrefs().autoHr);
  const connected = source === 'healthconnect' && hcConnected;

  const latest = useRef(args);
  latest.current = args;
  const inFlight = useRef(new Set<string>());
  const failed = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0); // dopo un nuovo collegamento si riprovano gli invii in attesa
  const linked = source === 'healthconnect';
  const fail = (err: unknown) => latest.current.notify(err instanceof Error ? err.message : t('La fonte dati non risponde'), 'error');

  /* ---- stato di Health Connect: permessi concessi e ultimo errore, mostrati nel pannello ---- */
  const [hcStatus, setHcStatus] = useState<hc.HealthConnectStatus | null>(null);
  // ultimo invio riuscito e ultimo errore, salvati sul telefono: si vedono anche dopo aver chiuso l'app
  const [hcLog, setHcLog] = useState<HcLog>(() => readJSON<HcLog>(HC_LOG_KEY, {}));
  const logHc = (p: HcLog) => setHcLog((l) => { const n = { ...l, ...p }; writeJSON(HC_LOG_KEY, n); return n; });
  const setLastError = (message: string | null) => logHc(message ? { error: message, errorAt: Date.now() } : { error: undefined, errorAt: undefined });
  const markSent = () => logHc({ sentAt: Date.now(), error: undefined, errorAt: undefined });
  const refreshStatus = useCallback(async () => {
    if (getHealthSource() !== 'healthconnect' || !hc.isHealthConnectConnected()) { setHcStatus(null); return; }
    setHcStatus(await hc.healthConnectStatus().catch(() => null));
  }, []);
  useEffect(() => { void refreshStatus(); }, [source, hcConnected, tick, refreshStatus]);
  const hcFail = (err: unknown) => {
    setLastError(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));
    fail(err);
  };

  /* ---- allenamento su Health Connect ---- */
  const syncSession = useCallback(async (s: WorkoutSession, quiet = false): Promise<boolean> => {
    if (getHealthSource() !== 'healthconnect' || inFlight.current.has(s.id)) return false;
    inFlight.current.add(s.id);
    try {
      await hc.writeWorkout(s);
      latest.current.actions.updateSession(s.id, { hcSynced: true });
      markSent();
      if (!quiet) latest.current.notify(t('Allenamento salvato in Health Connect'));
      return true;
    } catch (err) {
      failed.current.add(s.id);
      hcFail(err);
      return false;
    } finally {
      inFlight.current.delete(s.id);
    }
  }, []);

  /**
   * Health Connect: manda da solo, uno alla volta, tutto quello che non c'è ancora, anche gli allenamenti
   * e le pesate di prima del collegamento. Health Connect riconosce gli allenamenti già ricevuti (stesso id),
   * le pesate già presenti si saltano confrontandole con quelle lette. Un solo avviso alla fine.
   */
  const backfilling = useRef(false);
  const backfillHealthConnect = useCallback(async (sessions: WorkoutSession[], body: Measurement[]) => {
    backfilling.current = true;
    let sentSessions = 0;
    let sentBody = 0;
    let firstError: unknown = null;
    try {
      for (const s of sessions) {
        if (inFlight.current.has(s.id)) continue;
        inFlight.current.add(s.id);
        try {
          await hc.writeWorkout(s);
          latest.current.actions.updateSession(s.id, { hcSynced: true });
          sentSessions++;
        } catch (err) {
          failed.current.add(s.id);
          firstError ??= err;
          // senza permesso falliscono tutti: inutile continuare
          if (hc.isPermissionError(err)) { sessions.forEach((x) => failed.current.add(x.id)); break; }
        } finally {
          inFlight.current.delete(s.id);
        }
      }
      if (body.length) {
        const existing = await hc.readBody(3650).catch(() => []);
        for (const m of body) {
          if (inFlight.current.has(m.id)) continue;
          inFlight.current.add(m.id);
          try {
            if (!bodyAlreadyThere(m, existing)) {
              await hc.writeBody({ date: m.date, weightKg: m.weightKg, bodyFat: m.bodyFat });
              sentBody++;
            }
            latest.current.actions.updateMeasurement(m.id, { hcSynced: true });
          } catch (err) {
            failed.current.add(m.id);
            firstError ??= err;
          } finally {
            inFlight.current.delete(m.id);
          }
        }
      }
    } finally {
      backfilling.current = false;
    }
    if (firstError) hcFail(firstError);
    else if (sentSessions || sentBody) markSent();
    if (sentSessions > 1) latest.current.notify(t('Inviati {n} allenamenti a {app}', { n: sentSessions, app: 'Health Connect' }));
    if (sentBody > 1) latest.current.notify(t('Inviate {n} pesate a Health Connect', { n: sentBody }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (source !== 'healthconnect' || !hcConnected || !args.consented || backfilling.current) return;
    const sessions = autoLog ? sessionsForHealthConnect(args.sessions).filter((s) => !failed.current.has(s.id)) : [];
    const body = measurementsForHealthConnect(args.measurements).filter((m) => !failed.current.has(m.id));
    if (sessions.length || body.length) void backfillHealthConnect(sessions, body);
  }, [args.sessions, args.measurements, source, hcConnected, autoLog, tick, args.consented, backfillHealthConnect]);

  /** Allenamenti non ancora inviati alla fonte collegata (anche quelli salvati prima di collegarla). */
  const pendingFor = (sessions: WorkoutSession[]) =>
    getHealthSource() === 'healthconnect' ? sessionsForHealthConnect(sessions) : [];
  const unsent = connected ? pendingFor(args.sessions) : [];
  /** Reinvia tutti gli allenamenti non inviati, uno alla volta (dopo un tocco). */
  const syncAllSessions = useCallback(async () => {
    const list = pendingFor(latest.current.sessions);
    if (!list.length) return;
    setBusy(true);
    failed.current.clear();
    let sent = 0;
    try {
      for (const s of list) if (await syncSession(s, true)) sent++;
    } finally {
      setBusy(false);
    }
    const where = SOURCE_LABEL[getHealthSource()];
    latest.current.notify(sent === list.length ? t('Inviati {n} allenamenti a {app}', { n: sent, app: where }) : t('Inviati {n} allenamenti su {tot} a {app}', { n: sent, tot: list.length, app: where }), sent === list.length ? 'success' : 'error');
  }, [syncSession]);

  /* ---- pasti su Health Connect: solo le calorie, una volta (da qui non si possono modificare né cancellare) ---- */
  useEffect(() => {
    if (source !== 'healthconnect' || !hcConnected || !autoMeals || !args.consented) return;
    args.meals
      .filter((m) => m.healthSynced === false && !inFlight.current.has(m.id) && !failed.current.has(m.id))
      .forEach(async (m) => {
        inFlight.current.add(m.id);
        try {
          if (m.healthLogId !== 'hc') await hc.writeMeal(m);
          latest.current.actions.updateMeal(m.id, { healthSynced: true, healthLogId: 'hc' });
        } catch (err) {
          failed.current.add(m.id);
          fail(err);
        } finally {
          inFlight.current.delete(m.id);
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [args.meals, source, hcConnected, autoMeals, tick, args.consented]);

  /** Acqua aggiunta nell'app: va in Health Connect se è collegato e l'invio dei pasti è attivo. */
  const logWater = useCallback(async (ml: number, at?: number) => {
    if (source !== 'healthconnect' || !hcConnected || !autoMeals || !latest.current.consented || ml <= 0) return;
    try {
      await hc.writeWater(ml, at);
    } catch (err) {
      fail(err);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, hcConnected, autoMeals]);

  /** Calorie bruciate con l'attività nel giorno, da Health Connect. Null se non disponibili. */
  const readActiveCalories = useCallback(async (date: string): Promise<number | null> => {
    if (source !== 'healthconnect' || !hcConnected || !latest.current.consented) return null;
    return hc.readActiveCalories(date).catch(() => null);
  }, [source, hcConnected]);

  const importHeartRate = useCallback(async (s: WorkoutSession) => {
    if (!linked) return;
    setBusy(true);
    try {
      const hr = await hc.readHeartRate(s);
      if (!hr) {
        latest.current.notify(t("Non ci sono ancora dati di frequenza per questo allenamento. Sincronizza l'orologio e riprova tra qualche minuto."), 'error');
        return;
      }
      latest.current.actions.updateSession(s.id, { avgBpm: hr.avg, maxBpm: hr.max });
      latest.current.notify(t('Frequenza importata: {avg} bpm medi, {max} massimi', { avg: hr.avg, max: hr.max }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  /* ---- battito importato da solo: all'apertura, al ritorno nell'app e ogni tanto finché è aperta ---- */
  const hrTried = useRef(new Map<string, number>());
  const hrRunning = useRef(false);
  useEffect(() => {
    if (!connected || !autoHr || !args.consented) return;
    let stopped = false;
    // back = si torna nell'app, magari dopo aver sincronizzato l'orologio: si riprova subito
    const pass = async (back: boolean) => {
      if (stopped || hrRunning.current || document.visibilityState !== 'visible') return;
      hrRunning.current = true;
      const found: HeartRateSummary[] = [];
      try {
        for (const s of sessionsWithoutHeartRate(latest.current.sessions, Date.now())) {
          const now = Date.now();
          if (now - (hrTried.current.get(s.id) ?? 0) < (back ? 20_000 : heartRateRetryDelay(s, now))) continue;
          hrTried.current.set(s.id, now);
          const hr = await hc.readHeartRate(s).catch(() => null); // è un di più: nessun avviso di errore
          if (stopped) break;
          if (!hr || !heartRateIsComplete(s, hr, now)) continue;
          // nel frattempo può essere stato cancellato o avere già il battito
          if (!latest.current.sessions.some((x) => x.id === s.id && !x.avgBpm)) continue;
          latest.current.actions.updateSession(s.id, { avgBpm: hr.avg, maxBpm: hr.max });
          found.push(hr);
        }
      } finally {
        hrRunning.current = false;
      }
      if (found.length === 1) latest.current.notify(t('Frequenza importata: {avg} bpm medi, {max} massimi', { avg: found[0].avg, max: found[0].max }));
      else if (found.length) latest.current.notify(t('Frequenza importata in {n} allenamenti', { n: found.length }));
    };
    const onVisible = () => void pass(true);
    void pass(false);
    const timer = setInterval(() => void pass(false), 60_000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [connected, autoHr, args.consented, args.sessions.length, tick]);

  const importBody = useCallback(async () => {
    if (source === 'none') return;
    setBusy(true);
    try {
      const entries = await hc.readBody(30);
      const known = latest.current.measurements;
      const fresh = entries.filter((e) => !known.some((m) => m.date === e.date && (e.weightKg === undefined || m.weightKg === undefined || Math.abs(m.weightKg - e.weightKg) < 0.1)));
      fresh.forEach((e) =>
        latest.current.actions.addMeasurement({
          id: newId('m'), date: e.date, weightKg: e.weightKg, bodyFat: e.bodyFat, source: SOURCE_LABEL[source],
          healthSynced: true, sheetsSynced: latest.current.hasSheet ? false : undefined
        })
      );
      latest.current.notify(fresh.length ? t('Importate {n} pesate da {app}', { n: fresh.length, app: SOURCE_LABEL[source] }) : entries.length ? t('Nessuna pesata nuova: hai già tutto.') : t('{app} non ha pesate negli ultimi 30 giorni.', { app: SOURCE_LABEL[source] }));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  /** Attività registrate dall'orologio negli ultimi 14 giorni (Health Connect), con la frequenza se c'è. */
  const importWatch = useCallback(async () => {
    if (source !== 'healthconnect' || !hcConnected) return;
    if (!latest.current.consented) { latest.current.notify(t('Prima serve il consenso ai dati sulla salute.'), 'error'); return; }
    setBusy(true);
    try {
      const found = watchSessions(await hc.readWatchWorkouts(14), latest.current.sessions);
      for (const s of found) {
        const hr = await hc.readHeartRate(s).catch(() => null);
        latest.current.actions.addSession(hr ? { ...s, avgBpm: hr.avg, maxBpm: hr.max } : s);
      }
      latest.current.notify(found.length === 1 ? t("Importata 1 attività dall'orologio") : found.length ? t("Importate {n} attività dall'orologio", { n: found.length }) : t('Nessuna attività nuova negli ultimi 14 giorni.'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, hcConnected]);

  /** Collega la fonte scelta. */
  const connect = useCallback(async () => {
    setBusy(true);
    try {
      if (source === 'healthconnect') {
        await hc.connectHealthConnect();
        // gli allenamenti hanno un permesso a parte, chiesto dal plugin di Ferro
        const workouts = getHealthPrefs().autoLog ? await hc.requestWorkoutPermission().catch(() => false) : true;
        setLastError(null);
        latest.current.notify(workouts ? t('Health Connect collegato') : t('Health Connect collegato, ma senza il permesso per gli allenamenti: non verranno salvati lì.'), workouts ? 'success' : 'error');
      }
      failed.current.clear();
      setTick((n) => n + 1);
    } catch (err) {
      if (err instanceof Error && err.message) latest.current.notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const disconnect = () => hc.disconnectHealthConnect();

  return {
    source,
    setSource: setHealthSource,
    connected,
    autoLog,
    autoHr,
    autoMeals,
    busy,
    connect,
    disconnect,
    setAutoHr: (v: boolean) => setHealthPrefs({ autoHr: v }),
    setAutoLog: (v: boolean) => {
      failed.current.clear();
      setHealthPrefs({ autoLog: v });
      if (v && source === 'healthconnect') void hc.requestWorkoutPermission().catch(fail);
    },
    setAutoMeals: (v: boolean) => {
      failed.current.clear();
      setHealthPrefs({ autoMeals: v });
      // Health Connect: chi l'aveva già collegato deve concedere i nuovi permessi (calorie dei pasti e acqua)
      if (v && source === 'healthconnect') void connect();
    },
    logWater,
    readActiveCalories,
    syncSession: (s: WorkoutSession) => { failed.current.delete(s.id); return syncSession(s); },
    /** L'allenamento è già nella fonte collegata (per il pulsante e l'etichetta nello storico). */
    isSent: sessionInHealthConnect,
    hcStatus,
    lastError: hcLog.error ?? null,
    lastErrorAt: hcLog.errorAt,
    lastSentAt: hcLog.sentAt,
    refreshStatus,
    unsent: unsent.length,
    syncAllSessions,
    importHeartRate,
    importBody,
    importWatch
  };
}

export type HealthApi = ReturnType<typeof useHealthSync>;
