import { useCallback, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import type { Measurement } from '../types';
import { authErrorMessage, withGoogleToken } from '../services/firebase';
import { createPhotoFolder, deleteDriveFile, folderExists, shareFolder, unshareFolder, uploadPhoto } from '../services/googleDrive';
import { appendPhotoRow, clearPhotoRows } from '../services/googleSheets';
import { EMPTY_PHOTOS, POSES, driveFileUrl, hasPhotoConsent, photoFileName, preparePhoto, weightForWeek, type PhotoEntry, type PhotoPose, type PhotoShare } from '../lib/photos';
import { newId, todayISO } from '../lib/ids';
import { t } from '../lib/i18n';

interface Args {
  user: User | null;
  spreadsheetId: string;
  photos: PhotoShare;
  measurements: Measurement[];
  /** senza consenso ai dati sanitari il peso non si scrive accanto alle foto */
  healthConsent: boolean;
  onSave: (p: PhotoShare | null) => void;
  notify: (message: string, kind?: 'success' | 'error') => void;
}

export interface PhotoDraft {
  week: number;
  note: string;
  photos: Partial<Record<PhotoPose, { file: Blob; cutTop: number }>>;
}

/** Invio delle foto al coach, revoca dell'accesso ed eliminazione. Ogni azione parte da un tocco dell'atleta. */
export function usePhotoShare(args: Args) {
  const latest = useRef(args);
  latest.current = args;
  // più salvataggi nella stessa azione: si parte sempre dall'ultimo, senza aspettare Firestore
  const current = useRef(args.photos);
  current.current = args.photos;
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const save = useCallback((patch: Partial<PhotoShare>) => {
    current.current = { ...current.current, ...patch };
    latest.current.onSave(current.current);
  }, []);

  /** Una sola azione alla volta; true se è riuscita. */
  const run = useCallback(async (fn: (token: string) => Promise<void>, done: string): Promise<boolean> => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    try {
      await withGoogleToken(fn);
      latest.current.notify(done);
      return true;
    } catch (err) {
      latest.current.notify(authErrorMessage(err), 'error');
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  /** Cartella esistente e condivisa con il coach indicato. */
  const ensureFolder = useCallback(async (token: string, email: string): Promise<string> => {
    let { folderId } = current.current;
    if (!folderId || !(await folderExists(token, folderId))) {
      folderId = await createPhotoFolder(token);
      save({ folderId, permissionId: undefined });
    }
    const { permissionId, coachEmail } = current.current;
    if (permissionId && coachEmail !== email) {
      await unshareFolder(token, folderId, permissionId);
      save({ permissionId: undefined });
    }
    if (!current.current.permissionId) save({ permissionId: await shareFolder(token, folderId, email), coachEmail: email });
    return folderId;
  }, [save]);

  const send = useCallback((draft: PhotoDraft, coachEmail: string) => run(async (token) => {
    const a = latest.current;
    if (!hasPhotoConsent(current.current)) throw new Error(t('Serve il tuo consenso per mandare le foto.'));
    const date = todayISO();
    const files: PhotoEntry['files'] = {};
    const folderId = await ensureFolder(token, coachEmail.trim().toLowerCase());
    try {
      for (const pose of POSES) {
        const p = draft.photos[pose];
        if (p) files[pose] = await uploadPhoto(token, folderId, photoFileName(date, draft.week, pose), await preparePhoto(p.file, p.cutTop));
      }
      await appendPhotoRow(token, a.spreadsheetId, {
        date,
        week: draft.week,
        weight: a.healthConsent ? weightForWeek(a.measurements, draft.week) : '',
        links: POSES.map((p) => (files[p] ? driveFileUrl(files[p]) : undefined)),
        note: draft.note.trim()
      });
    } catch (err) {
      // niente foto a metà: ciò che è già salito si toglie, e l'atleta può riprovare
      await Promise.all(Object.values(files).map((id) => deleteDriveFile(token, id).catch(() => undefined)));
      throw err;
    }
    const entry: PhotoEntry = { id: newId('f'), date, week: draft.week, files, note: draft.note.trim() || undefined, spreadsheetId: a.spreadsheetId };
    save({ entries: [...current.current.entries, entry] });
  }, t('Foto inviate al coach')), [run, ensureFolder, save]);

  /** Toglie dal foglio i collegamenti; se il foglio non è più raggiungibile le foto si eliminano lo stesso. */
  const clearRows = async (token: string, entries: PhotoEntry[]) => {
    for (const id of new Set(entries.map((e) => e.spreadsheetId).filter(Boolean))) {
      const links = entries.filter((e) => e.spreadsheetId === id).flatMap((e) => Object.values(e.files).map(driveFileUrl));
      await clearPhotoRows(token, id, links).catch((err) => console.warn('foto nel foglio', err));
    }
  };

  const remove = useCallback((entry: PhotoEntry) => run(async (token) => {
    for (const id of Object.values(entry.files)) await deleteDriveFile(token, id);
    save({ entries: current.current.entries.filter((e) => e.id !== entry.id) });
    await clearRows(token, [entry]);
  }, t('Foto eliminate')), [run, save]);

  const revokeAccess = useCallback(() => run(async (token) => {
    const { folderId, permissionId } = current.current;
    if (folderId && permissionId) await unshareFolder(token, folderId, permissionId);
    save({ permissionId: undefined });
  }, t('Il coach non può più aprire le foto')), [run, save]);

  /** Elimina cartella, foto e consenso. */
  const removeAll = useCallback(() => run(async (token) => {
    const { folderId, entries } = current.current;
    if (folderId) await deleteDriveFile(token, folderId);
    current.current = EMPTY_PHOTOS;
    latest.current.onSave(null);
    await clearRows(token, entries);
  }, t('Foto eliminate')), [run]);

  return { photos: args.photos, busy, save, send, remove, revokeAccess, removeAll };
}

export type PhotoShareApi = ReturnType<typeof usePhotoShare>;
