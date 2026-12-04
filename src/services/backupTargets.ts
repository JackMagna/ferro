import { Capacitor } from '@capacitor/core';
import { downloadText } from '../lib/download';
import { readSetting, writeSetting } from './backupStore';

/**
 * Dove finiscono le copie, oltre a IndexedDB:
 * - «Salva una copia»: condivisione del telefono (iPhone: «Salva su File» / iCloud Drive; Android: Drive, File…)
 *   oppure download nel browser del computer;
 * - una cartella scelta, scritta da sola a ogni modifica (solo Chrome ed Edge su computer: File System Access);
 * - nell'app Android, un file nella memoria dell'app, che entra nel backup di Google del telefono
 *   (Backup automatico di Android, se attivo) e torna dopo una reinstallazione.
 */

function isNative() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** Telefono o tablet nel browser: lì si usa la condivisione, che permette di scegliere dove salvare. */
const touchDevice = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Salva una copia fuori dall'app. false se l'utente ha annullato. Va chiamata da un tocco (la condivisione lo richiede). */
export async function saveCopy(filename: string, text: string): Promise<boolean> {
  if (isNative()) {
    await downloadText(filename, text, 'application/json');
    return true;
  }
  if (touchDevice() && typeof navigator.share === 'function' && typeof File === 'function') {
    const file = new File([text], filename, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: filename });
        return true;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return false;
        // condivisione non riuscita (es. permesso negato): si prova col download
      }
    }
  }
  await downloadText(filename, text, 'application/json');
  return true;
}

/* ---------- Cartella scelta (File System Access) ---------- */

interface PermissionHandle {
  name: string;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(d: string): Promise<void>; close(): Promise<void> }> }>;
}
type PickerWindow = Window & { showDirectoryPicker?: (o?: { mode?: 'readwrite'; id?: string; startIn?: string }) => Promise<PermissionHandle> };

const FOLDER = 'folder';
export const FOLDER_FILE = 'ferro-backup.json';

/** solo sul computer: sui telefoni il selettore di cartelle non c'è (o non regge le scritture in background) */
export const folderSupported = () => typeof window !== 'undefined' && typeof (window as PickerWindow).showDirectoryPicker === 'function' && !isNative() && !touchDevice();

export interface FolderStatus {
  name: string;
  /** false: il browser chiede di nuovo il permesso (dopo il riavvio); serve un tocco su «Riattiva» */
  granted: boolean;
}

async function handle(): Promise<PermissionHandle | null> {
  try {
    return (await readSetting<PermissionHandle>(FOLDER)) ?? null;
  } catch {
    return null;
  }
}

export async function folderStatus(): Promise<FolderStatus | null> {
  const h = await handle();
  if (!h) return null;
  const state = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt' as const) : 'granted';
  return { name: h.name, granted: state === 'granted' };
}

/** Chiede la cartella. null se annullato. */
export async function pickFolder(): Promise<FolderStatus | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) return null;
  try {
    const h = await picker.call(window, { mode: 'readwrite', id: 'ferro-backup', startIn: 'documents' });
    await writeSetting(FOLDER, h);
    return { name: h.name, granted: true };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

/** Dopo un riavvio del browser il permesso va richiesto con un tocco. */
export async function regrantFolder(): Promise<boolean> {
  const h = await handle();
  if (!h?.requestPermission) return !!h;
  return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function forgetFolder() {
  await writeSetting(FOLDER, undefined);
}

/** Scrive la copia nella cartella, se c'è e il permesso è ancora valido. Non chiede nulla all'utente. */
export async function writeToFolder(text: string): Promise<boolean> {
  const h = await handle();
  if (!h) return false;
  if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') return false;
  const file = await h.getFileHandle(FOLDER_FILE, { create: true });
  const w = await file.createWritable();
  await w.write(text);
  await w.close();
  return true;
}

/* ---------- App Android: copia nella memoria dell'app (Backup automatico di Android) ---------- */

const DEVICE_FILE = 'ferro-backup.json';

export const deviceCopySupported = () => isNative() && Capacitor.getPlatform() === 'android';

export async function writeDeviceCopy(text: string): Promise<void> {
  if (!deviceCopySupported()) return;
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  await Filesystem.writeFile({ path: DEVICE_FILE, data: text, directory: Directory.Data, encoding: Encoding.UTF8 });
}

export async function readDeviceCopy(): Promise<string | null> {
  if (!deviceCopySupported()) return null;
  try {
    const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
    const r = await Filesystem.readFile({ path: DEVICE_FILE, directory: Directory.Data, encoding: Encoding.UTF8 });
    return typeof r.data === 'string' ? r.data : null;
  } catch {
    return null;
  }
}

/** Chiede al browser di non cancellare da solo i dati di Ferro quando manca spazio. */
export async function askPersistentStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted?.()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}
