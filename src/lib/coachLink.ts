/**
 * Link della scheda del coach: il coach manda all'atleta un link di Ferro che contiene l'ID del foglio Google
 * (e, se vuole, il nome della scheda da leggere). Ferro lo riconosce e apre subito l'anteprima della scheda,
 * senza che l'atleta debba incollare nulla.
 *
 * Forme accettate:
 * - https://ferroworkout.com/scheda/?id=<ID>&tab=<nome>   (link da mandare: su Android apre l'app se c'è)
 * - https://ferroworkout.com/app/?scheda=<ID>&tab=<nome>  (l'app web, dopo la pagina /scheda/)
 * Valgono anche i link col vecchio indirizzo palestra-kohl.vercel.app: si guarda solo il percorso.
 * Nel link c'è solo l'ID del foglio: chi lo apre deve comunque avere il foglio condiviso dal coach.
 */
export const COACH_LINK_BASE = 'https://ferroworkout.com/scheda/';
export const PENDING_COACH_LINK_KEY = 'irontrack:coach-link';
/** Un link non usato dopo 30 giorni si dimentica. */
const PENDING_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface CoachLink {
  sheetId: string;
  tab?: string;
}

/** Gli ID dei fogli Google sono lunghi (44 caratteri): sotto i 20 è quasi certamente un errore di battitura. */
const SHEET_ID = /^[a-zA-Z0-9_-]{20,100}$/;

/** ID del foglio da un link di Google Sheets o dall'ID nudo; null se non sembra un foglio. */
export function sheetIdFrom(input: string): string | null {
  const trimmed = input.trim();
  const fromUrl = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  const id = fromUrl ? fromUrl[1] : trimmed;
  return SHEET_ID.test(id) ? id : null;
}

function cleanTab(tab: string | null | undefined): string | undefined {
  const value = tab?.trim().slice(0, 100);
  return value ? value : undefined;
}

/** Link da mandare all'atleta, o null se il foglio non è valido. */
export function buildCoachLink(sheet: string, tab?: string, base = COACH_LINK_BASE): string | null {
  const id = sheetIdFrom(sheet);
  if (!id) return null;
  const params = new URLSearchParams({ id });
  const name = cleanTab(tab);
  if (name) params.set('tab', name);
  return `${base}?${params}`;
}

/** Legge un link della scheda (pagina /scheda/ o app con ?scheda=); null se il link non ne contiene uno. */
export function readCoachLink(href: string): CoachLink | null {
  let url: URL;
  try {
    url = new URL(href, 'https://ferroworkout.com/');
  } catch {
    return null;
  }
  const onLinkPage = /\/scheda\/?$/.test(url.pathname);
  const raw = url.searchParams.get('scheda') ?? (onLinkPage ? url.searchParams.get('id') : null);
  if (!raw) return null;
  const sheetId = sheetIdFrom(raw);
  if (!sheetId) return null;
  const tab = cleanTab(url.searchParams.get('tab'));
  return tab ? { sheetId, tab } : { sheetId };
}

/** Lo stesso indirizzo senza i parametri del link della scheda (per non rileggerlo a ogni ricarica). */
export function withoutCoachParams(href: string): string {
  const url = new URL(href);
  url.searchParams.delete('scheda');
  url.searchParams.delete('tab');
  return `${url.pathname}${url.search}${url.hash}`;
}

interface StoredLink extends CoachLink {
  at: number;
}

/** Il link resta salvato finché l'atleta non ha fatto l'accesso e visto la scheda. */
export function savePendingCoachLink(link: CoachLink, storage: Storage = localStorage, now = Date.now()) {
  try {
    storage.setItem(PENDING_COACH_LINK_KEY, JSON.stringify({ ...link, at: now } satisfies StoredLink));
  } catch {
    /* spazio pieno o modalità privata: il link vale solo per questa apertura */
  }
}

export function loadPendingCoachLink(storage: Storage = localStorage, now = Date.now()): CoachLink | null {
  try {
    const raw = storage.getItem(PENDING_COACH_LINK_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredLink>;
    const sheetId = typeof stored.sheetId === 'string' ? sheetIdFrom(stored.sheetId) : null;
    if (!sheetId || typeof stored.at !== 'number' || now - stored.at > PENDING_TTL_MS) {
      storage.removeItem(PENDING_COACH_LINK_KEY);
      return null;
    }
    const tab = cleanTab(stored.tab);
    return tab ? { sheetId, tab } : { sheetId };
  } catch {
    return null;
  }
}

export function clearPendingCoachLink(storage: Storage = localStorage) {
  try {
    storage.removeItem(PENDING_COACH_LINK_KEY);
  } catch {
    /* niente da fare */
  }
}

/** Cerca un link della scheda dentro un testo qualsiasi (appunti, messaggio incollato). */
export function findCoachLink(text: string): CoachLink | null {
  for (const candidate of text.match(/https?:\/\/[^\s<>"']+/g) ?? []) {
    const found = readCoachLink(candidate);
    if (found) return found;
  }
  return null;
}
