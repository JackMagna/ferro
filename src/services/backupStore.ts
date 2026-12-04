import type { BackupSummary } from '../lib/backup';

/**
 * Copie automatiche sul dispositivo, in IndexedDB (separato da localStorage, dove stanno i dati dell'app:
 * se uno dei due si rovina o si svuota per sbaglio, l'altro resta). Contiene anche la cartella scelta
 * per le copie (File System Access, solo nei browser che la offrono).
 */
const DB = 'ferro-backup';
const SNAPSHOTS = 'snapshots';
const SETTINGS = 'settings';

export interface SnapshotMeta {
  /** 'YYYY-MM-DD' oppure una chiave speciale come «prima-del-ripristino» */
  day: string;
  savedAt: number;
  summary: BackupSummary;
}
interface SnapshotRow extends SnapshotMeta {
  text: string;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB non disponibile'));
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOTS)) db.createObjectStore(SNAPSHOTS, { keyPath: 'day' });
      if (!db.objectStoreNames.contains(SETTINGS)) db.createObjectStore(SETTINGS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB non apribile'));
    req.onblocked = () => reject(new Error('IndexedDB bloccato'));
  }).catch((err) => {
    opening = null;
    throw err;
  });
  return opening;
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error ?? new Error('Transazione non riuscita'));
    tx.onabort = () => reject(tx.error ?? new Error('Transazione annullata'));
  }));
}

export async function putSnapshot(day: string, text: string, summary: BackupSummary, savedAt = Date.now()): Promise<void> {
  const row: SnapshotRow = { day, savedAt, summary, text };
  await run(SNAPSHOTS, 'readwrite', (s) => s.put(row));
}

/** Copie dalla più recente, senza il contenuto. */
export async function listSnapshots(): Promise<SnapshotMeta[]> {
  const rows = (await run<SnapshotRow[]>(SNAPSHOTS, 'readonly', (s) => s.getAll() as IDBRequest<SnapshotRow[]>)) ?? [];
  return rows.map(({ day, savedAt, summary }) => ({ day, savedAt, summary })).sort((a, b) => b.savedAt - a.savedAt);
}

export async function readSnapshot(day: string): Promise<string | null> {
  const row = await run<SnapshotRow | undefined>(SNAPSHOTS, 'readonly', (s) => s.get(day) as IDBRequest<SnapshotRow | undefined>);
  return row?.text ?? null;
}

export async function deleteSnapshots(days: string[]): Promise<void> {
  if (!days.length) return;
  await run(SNAPSHOTS, 'readwrite', (s) => { days.forEach((d) => s.delete(d)); });
}

export async function readSetting<T>(key: string): Promise<T | undefined> {
  return run<T>(SETTINGS, 'readonly', (s) => s.get(key) as IDBRequest<T>);
}

export async function writeSetting(key: string, value: unknown): Promise<void> {
  await run(SETTINGS, 'readwrite', (s) => { if (value === undefined) s.delete(key); else s.put(value, key); });
}
