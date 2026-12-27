import { GoogleTokenExpiredError } from './firebase';
import { t } from '../lib/i18n';

/**
 * Google Drive per le foto dei progressi. Basta l'ambito drive.file, già chiesto con Google Fogli:
 * Ferro vede e modifica solo la cartella e i file che ha creato, nient'altro del Drive.
 */
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_NAME = 'Ferro – foto per il coach';

export class DriveNotFoundError extends Error {
  constructor() {
    super(t('File non trovato su Google Drive.'));
    this.name = 'DriveNotFoundError';
  }
}

async function call(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (res.ok) return res;
  if (res.status === 401) throw new GoogleTokenExpiredError();
  if (res.status === 404) throw new DriveNotFoundError();
  const error = (await res.json().catch(() => null))?.error;
  const reason: string = error?.errors?.[0]?.reason ?? '';
  if (reason === 'storageQuotaExceeded') throw new Error(t('Il tuo Google Drive è pieno: libera spazio e riprova.'));
  if (reason === 'accessNotConfigured') throw new Error(t('Google Drive non è ancora attivo per Ferro. Riprova più avanti.'));
  throw new Error(t('Errore Google Drive ({stato}): {motivo}', { stato: res.status, motivo: error?.message ?? res.statusText }));
}

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Crea la cartella delle foto: privata finché non la si condivide. */
export async function createPhotoFolder(token: string): Promise<string> {
  const res = await call(token, `${API}?fields=id`, json('POST', { name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }));
  return (await res.json()).id;
}

/** false se la cartella è stata eliminata o messa nel cestino da Drive. */
export async function folderExists(token: string, id: string): Promise<boolean> {
  try {
    const res = await call(token, `${API}/${encodeURIComponent(id)}?fields=trashed`);
    return !(await res.json()).trashed;
  } catch (err) {
    if (err instanceof DriveNotFoundError) return false;
    throw err;
  }
}

/** Dà al coach la sola lettura della cartella (Google gli manda un'email). Restituisce l'id del permesso. */
export async function shareFolder(token: string, folderId: string, email: string): Promise<string> {
  const res = await call(token, `${API}/${encodeURIComponent(folderId)}/permissions?fields=id&sendNotificationEmail=true`, json('POST', { type: 'user', role: 'reader', emailAddress: email }));
  return (await res.json()).id;
}

/** Toglie l'accesso; se il permesso non c'è già più va bene lo stesso. */
export async function unshareFolder(token: string, folderId: string, permissionId: string): Promise<void> {
  await call(token, `${API}/${encodeURIComponent(folderId)}/permissions/${encodeURIComponent(permissionId)}`, { method: 'DELETE' }).catch(ignoreMissing);
}

/** Carica una foto nella cartella; chi la può solo leggere non ha i pulsanti per scaricarla o copiarla. */
export async function uploadPhoto(token: string, folderId: string, name: string, photo: Blob): Promise<string> {
  const boundary = `ferro${Math.random().toString(36).slice(2)}`;
  const meta = JSON.stringify({ name, parents: [folderId], copyRequiresWriterPermission: true });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: image/jpeg\r\n\r\n`,
    photo,
    `\r\n--${boundary}--`
  ]);
  const res = await call(token, `${UPLOAD}?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body });
  return (await res.json()).id;
}

/** Elimina per sempre un file o la cartella con tutto il contenuto (non passa dal cestino). */
export async function deleteDriveFile(token: string, id: string): Promise<void> {
  await call(token, `${API}/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(ignoreMissing);
}

function ignoreMissing(err: unknown) {
  if (!(err instanceof DriveNotFoundError)) throw err;
}
