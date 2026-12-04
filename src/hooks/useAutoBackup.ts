import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppData, AppDataActions } from './useAppData';
import type { LocalData } from '../services/localStore';
import {
  backupFileName, backupSummary, backupText, dataFingerprint, DEFAULT_PREFS, exportDue, firstActivityAt, isBackup, makeBackup,
  markExported, snapshotsToKeep, snooze as snoozePrefs, worthBackingUp, type BackupPrefs, type BackupSummary, type ExportEvery
} from '../lib/backup';
import { todayISO } from '../lib/ids';
import { readJSON, writeJSON } from '../lib/storage';
import { t } from '../lib/i18n';
import { deleteSnapshots, listSnapshots, putSnapshot, readSnapshot, type SnapshotMeta } from '../services/backupStore';
import {
  askPersistentStorage, deviceCopySupported, folderStatus, folderSupported, forgetFolder, pickFolder, readDeviceCopy, regrantFolder,
  saveCopy as saveCopyTo, writeDeviceCopy, writeToFolder, type FolderStatus
} from '../services/backupTargets';

const PREFS = 'irontrack:backup';
const DISMISSED = 'irontrack:backup-offer-dismissed';
/** copia fatta subito prima di un ripristino, per poter tornare indietro */
export const BEFORE_RESTORE = 'prima-del-ripristino';
/** la copia nella memoria dell'app Android */
export const DEVICE_COPY = 'android';

export interface RestoreOffer {
  key: string;
  savedAt: number;
  summary: BackupSummary;
}

export interface AutoBackupApi {
  /** solo senza account: con l'account i dati sono già nel cloud */
  enabled: boolean;
  snapshots: SnapshotMeta[];
  prefs: BackupPrefs;
  setEvery(every: ExportEvery): void;
  /** è ora di salvare una copia fuori dal telefono */
  due: boolean;
  snooze(): void;
  /** salva una copia fuori dall'app (condivisione o download); va chiamata da un tocco */
  saveCopy(): Promise<void>;
  folderSupported: boolean;
  folder: FolderStatus | null;
  pickFolder(): Promise<void>;
  regrantFolder(): Promise<void>;
  forgetFolder(): Promise<void>;
  /** app Android: copia anche nel backup di Google del telefono */
  deviceCopy: boolean;
  restore(key: string): Promise<void>;
  /** dati vuoti ma c'è una copia: proposta di ripristino */
  offer: RestoreOffer | null;
  dismissOffer(): void;
  /** il browser non cancellerà i dati da solo */
  persisted: boolean | null;
}

const toLocal = (d: AppData): LocalData => ({
  program: d.program, sessions: d.sessions, measurements: d.measurements, meals: d.meals, dietPlan: d.dietPlan,
  spreadsheetId: d.spreadsheetId, savedMeals: d.savedMeals, water: d.water
});

interface Options {
  guest: boolean;
  data: AppData;
  importAll: AppDataActions['importAll'];
  notify: (msg: string, kind?: 'success' | 'error') => void;
}

/**
 * Backup automatico per chi usa Ferro senza account.
 * A ogni modifica (al massimo una scrittura ogni pochi secondi) salva la copia del giorno in IndexedDB,
 * ne tiene 7 giornaliere e 4 settimanali, la scrive nella cartella scelta e, nell'app Android, nella memoria
 * dell'app (che il Backup automatico di Android porta su Google Drive). Ricorda ogni tanto di salvarne una
 * copia fuori dal telefono e, se i dati spariscono, propone di ripristinare l'ultima copia.
 */
export function useAutoBackup({ guest, data, importAll, notify }: Options): AutoBackupApi {
  const enabled = guest && data.ready;
  const [snapshots, setSnapshots] = useState<SnapshotMeta[]>([]);
  const [prefs, setPrefs] = useState<BackupPrefs>(() => ({ ...DEFAULT_PREFS, ...readJSON<Partial<BackupPrefs>>(PREFS, {}) }));
  const [folder, setFolder] = useState<FolderStatus | null>(null);
  const [offer, setOffer] = useState<RestoreOffer | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const lastPrint = useRef<string | null>(null);
  const notifyRef = useRef(notify);
  notifyRef.current = notify;

  const local = toLocal(data);
  const print = enabled ? dataFingerprint(local) : '';
  const hasData = enabled && worthBackingUp(local);

  const updatePrefs = useCallback((fn: (p: BackupPrefs) => BackupPrefs) => {
    setPrefs((p) => {
      const next = fn(p);
      writeJSON(PREFS, next);
      return next;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSnapshots(await listSnapshots());
    } catch {
      setSnapshots([]);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    if (folderSupported()) void folderStatus().then(setFolder);
  }, [enabled, refresh]);

  // copia automatica: dopo qualche secondo di calma, solo se i dati sono cambiati
  useEffect(() => {
    if (!enabled || !hasData || lastPrint.current === print) return;
    const timer = setTimeout(() => {
      void (async () => {
        const text = backupText(makeBackup(local));
        try {
          await putSnapshot(todayISO(), text, backupSummary(local));
          const all = await listSnapshots();
          const keep = new Set(snapshotsToKeep(all.map((s) => s.day)));
          await deleteSnapshots(all.filter((s) => !keep.has(s.day)).map((s) => s.day));
          lastPrint.current = print;
          await refresh();
        } catch (err) {
          console.warn('Copia automatica non riuscita', err);
        }
        await writeDeviceCopy(text).catch((err) => console.warn('Copia nella memoria dell’app non riuscita', err));
        const wrote = await writeToFolder(text).catch((err) => {
          console.warn('Copia nella cartella non riuscita', err);
          return false;
        });
        if (wrote) updatePrefs((p) => markExported(p, print));
        else if (folderSupported()) void folderStatus().then(setFolder);
        if (persisted == null) setPersisted(await askPersistentStorage());
      })();
    }, 2500);
    return () => clearTimeout(timer);
    // `local` cambia a ogni render: conta l'impronta
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, hasData, print]);

  // dati vuoti (cancellati dal browser, app reinstallata…) ma c'è una copia: si propone di ripristinarla
  useEffect(() => {
    if (!enabled || hasData) {
      setOffer(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const dismissed = readJSON<number>(DISMISSED, 0);
      const list = await listSnapshots().catch(() => [] as SnapshotMeta[]);
      const candidates: RestoreOffer[] = list.filter((s) => s.day !== BEFORE_RESTORE).map((s) => ({ key: s.day, savedAt: s.savedAt, summary: s.summary }));
      const device = await readDeviceCopy();
      if (device) {
        try {
          const b: unknown = JSON.parse(device);
          if (isBackup(b)) candidates.push({ key: DEVICE_COPY, savedAt: Date.parse(b.exportedAt ?? '') || 0, summary: backupSummary(b) });
        } catch {
          /* file rovinato: si ignora */
        }
      }
      const best = candidates
        .filter((c) => c.summary.sessions + c.summary.measurements + c.summary.meals > 0 && c.savedAt > dismissed)
        .sort((a, b) => b.savedAt - a.savedAt)[0];
      if (!cancelled) setOffer(best ?? null);
    })();
    return () => { cancelled = true; };
  }, [enabled, hasData]);

  const restore = useCallback(async (key: string) => {
    const text = key === DEVICE_COPY ? await readDeviceCopy() : await readSnapshot(key).catch(() => null);
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!isBackup(parsed)) {
      notifyRef.current(t('Questa copia non si può leggere.'), 'error');
      return;
    }
    const s = backupSummary(parsed);
    if (!window.confirm(t('Ripristinare la copia? Tornano scheda, {n} allenamenti, misure e pasti di quel momento. I dati di adesso vengono sostituiti (ne resta una copia).', { n: s.sessions }))) return;
    try {
      if (worthBackingUp(local)) await putSnapshot(BEFORE_RESTORE, backupText(makeBackup(local)), backupSummary(local));
      await importAll(parsed as never);
      lastPrint.current = null;
      setOffer(null);
      notifyRef.current(t('Copia ripristinata'));
      await refresh();
    } catch (err) {
      notifyRef.current(t('Ripristino non riuscito: {motivo}', { motivo: err instanceof Error ? err.message : '' }), 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importAll, refresh, print]);

  return {
    enabled,
    snapshots,
    prefs,
    setEvery: (every) => updatePrefs((p) => ({ ...p, every, snoozeUntil: undefined })),
    due: hasData && exportDue(prefs, print, firstActivityAt(local)),
    snooze: () => updatePrefs((p) => snoozePrefs(p)),
    async saveCopy() {
      // il testo si prepara prima di ogni attesa: la condivisione deve partire subito dopo il tocco
      const text = backupText(makeBackup(local));
      const done = await saveCopyTo(backupFileName(todayISO()), text);
      if (done) updatePrefs((p) => markExported(p, print));
    },
    folderSupported: enabled && folderSupported(),
    folder,
    async pickFolder() {
      try {
        const f = await pickFolder();
        if (!f) return;
        setFolder(f);
        if (await writeToFolder(backupText(makeBackup(local)))) updatePrefs((p) => markExported(p, print));
        notifyRef.current(t('Le copie andranno nella cartella «{nome}»', { nome: f.name }));
      } catch (err) {
        notifyRef.current(t('Cartella non disponibile: {motivo}', { motivo: err instanceof Error ? err.message : '' }), 'error');
      }
    },
    async regrantFolder() {
      if (!(await regrantFolder())) return;
      setFolder(await folderStatus());
      if (await writeToFolder(backupText(makeBackup(local)))) updatePrefs((p) => markExported(p, print));
    },
    async forgetFolder() {
      await forgetFolder();
      setFolder(null);
    },
    deviceCopy: enabled && deviceCopySupported(),
    restore,
    offer,
    dismissOffer() {
      if (offer) writeJSON(DISMISSED, offer.savedAt);
      setOffer(null);
    },
    persisted
  };
}
