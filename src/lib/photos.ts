import type { Measurement } from '../types';

/**
 * Foto dei progressi per il coach. Le immagini stanno nel Google Drive dell'atleta, in una cartella condivisa
 * in sola lettura con l'email del coach; in Ferro (users/{uid}.photos) restano solo id dei file, date e note.
 * Il consenso è separato da quello sui dati sanitari: qui un'altra persona vede il corpo dell'atleta.
 */
export type PhotoPose = 'front' | 'side' | 'back';
export const POSES: PhotoPose[] = ['front', 'side', 'back'];
/** Nome della posa nei file e nel foglio: sempre in italiano, come le altre schede scritte da Ferro. */
export const POSE_SHEET_NAME: Record<PhotoPose, string> = { front: 'Fronte', side: 'Lato', back: 'Schiena' };

export const PHOTO_CONSENT_VERSION = 1;

export interface PhotoEntry {
  id: string;
  /** AAAA-MM-GG */
  date: string;
  week: number;
  /** id dei file su Google Drive */
  files: Partial<Record<PhotoPose, string>>;
  note?: string;
  /** foglio in cui è stata scritta la riga */
  spreadsheetId: string;
}

export interface PhotoShare {
  /** dato insieme alla dichiarazione di essere maggiorenne */
  consent?: { version: number; at: string };
  coachEmail?: string;
  /** cartella su Google Drive */
  folderId?: string;
  /** permesso del coach sulla cartella; assente = il coach non ha accesso */
  permissionId?: string;
  entries: PhotoEntry[];
}

export const EMPTY_PHOTOS: PhotoShare = { entries: [] };

export const hasPhotoConsent = (p: PhotoShare) => p.consent?.version === PHOTO_CONSENT_VERSION;

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

export const driveFileUrl = (id: string) => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`;

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);

/** Legge i dati salvati nel cloud; le voci senza file si scartano. */
export function normalizePhotos(raw: unknown): PhotoShare {
  if (!raw || typeof raw !== 'object') return EMPTY_PHOTOS;
  const r = raw as Record<string, unknown>;
  const c = r.consent as { version?: unknown; at?: unknown } | undefined;
  const entries = (Array.isArray(r.entries) ? r.entries : []).flatMap((item): PhotoEntry[] => {
    const e = (item ?? {}) as Record<string, unknown>;
    const saved = (e.files ?? {}) as Record<string, unknown>;
    const files = Object.fromEntries(POSES.flatMap((p) => (text(saved[p]) ? [[p, saved[p]]] : []))) as PhotoEntry['files'];
    const id = text(e.id);
    const date = text(e.date);
    if (!id || !date || !Object.keys(files).length) return [];
    return [{ id, date, week: Number(e.week) || 1, files, note: text(e.note), spreadsheetId: text(e.spreadsheetId) ?? '' }];
  });
  return {
    consent: typeof c?.version === 'number' && text(c.at) ? { version: c.version, at: c.at as string } : undefined,
    coachEmail: text(r.coachEmail),
    folderId: text(r.folderId),
    permissionId: text(r.permissionId),
    entries
  };
}

/** Nome del file su Drive, in ordine di data: «2027-01-04 settimana 1 fronte.jpg». */
export const photoFileName = (date: string, week: number, pose: PhotoPose) => `${date} settimana ${week} ${POSE_SHEET_NAME[pose].toLowerCase()}.jpg`;

/** Peso da scrivere accanto alle foto: l'ultimo registrato nella stessa settimana della scheda, altrimenti vuoto. Va nel foglio del coach: sempre con la virgola. */
export function weightForWeek(measurements: Measurement[], week: number): string {
  const same = measurements.filter((m) => m.week === week && m.weightKg !== undefined).sort((a, b) => a.date.localeCompare(b.date));
  const last = same[same.length - 1];
  return last ? last.weightKg!.toLocaleString('it-IT', { maximumFractionDigits: 1 }) : '';
}

/** Misure finali: lato lungo al massimo `max`, dopo aver tolto la fascia in alto (0-0,5 dell'altezza). */
export function photoSize(width: number, height: number, cutTop: number, max = 1600) {
  const cut = Math.round(height * Math.min(0.5, Math.max(0, cutTop)));
  const h = height - cut;
  const k = Math.min(1, max / Math.max(width, h));
  return { sy: cut, sh: h, width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(h * k)) };
}

/**
 * Immagine del canvas in un file. Si usa toDataURL e non toBlob: toBlob lavora solo quando la pagina è libera,
 * e nella WebView di Android, a schermo fermo, ha impiegato 4 secondi contro 0,15.
 */
export function dataUrlToBlob(url: string): Blob {
  const [head, data] = url.split(',');
  const type = /^data:(image\/[a-z]+);base64$/.exec(head)?.[1];
  if (!type || !data) throw new Error('canvas');
  return new Blob([Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))], { type });
}

/**
 * Ridisegna la foto in JPEG, più piccola e senza la fascia tagliata in alto.
 * Passando dal canvas spariscono anche i dati nascosti del file (posizione GPS, modello del telefono).
 */
export async function preparePhoto(file: Blob, cutTop = 0): Promise<Blob> {
  const img = await createImageBitmap(file);
  try {
    const s = photoSize(img.width, img.height, cutTop);
    const c = document.createElement('canvas');
    c.width = s.width;
    c.height = s.height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, s.sy, img.width, s.sh, 0, 0, s.width, s.height);
    return dataUrlToBlob(c.toDataURL('image/jpeg', 0.85));
  } finally {
    img.close();
  }
}
