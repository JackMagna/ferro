// Firebase senza SDK di amministrazione: ogni lettura e scrittura usa l'accesso della persona, quindi valgono le regole di firestore.rules.
import { firebase } from './config.js';

/** L'accesso Firebase non vale più (account eliminato, password cambiata, accesso revocato). */
export class AccessoScaduto extends Error {}
/** Il documento è cambiato tra la lettura e la scrittura. */
export class Conflitto extends Error {}

const ATTESA = 8000;

/** Dal gettone di rinnovo Firebase a un ID token nuovo. La risposta di Google dice anche di chi è: è la prova dell'identità. */
export async function accessoFirebase(rinnovo) {
  const { accesso, chiave } = firebase();
  const risposta = await fetch(`${accesso}?key=${encodeURIComponent(chiave)}`, {
    method: 'POST',
    // la chiave web può essere limitata agli indirizzi del sito
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Referer: 'https://ferroworkout.com/' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rinnovo }),
    signal: AbortSignal.timeout(ATTESA)
  });
  if (!risposta.ok) {
    const motivo = String((await risposta.json().catch(() => null))?.error?.message ?? '');
    if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|INVALID_GRANT|MISSING_REFRESH_TOKEN/.test(motivo)) throw new AccessoScaduto(motivo);
    throw new Error(`Firebase ha risposto ${risposta.status}`);
  }
  const d = await risposta.json();
  if (!d.id_token || !d.user_id || !d.refresh_token) throw new Error('Risposta di Firebase incompleta');
  return { idToken: d.id_token, uid: String(d.user_id), rinnovo: d.refresh_token, secondi: Number(d.expires_in) || 3600 };
}

/* ---------- valori Firestore ---------- */

export function leggiValore(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(leggiValore);
  if ('mapValue' in v) return leggiCampi(v.mapValue.fields);
  return null;
}
const leggiCampi = (campi) => Object.fromEntries(Object.entries(campi ?? {}).map(([k, v]) => [k, leggiValore(v)]));

export function scriviValore(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isSafeInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(scriviValore) } };
  return { mapValue: { fields: scriviCampi(v) } };
}
const scriviCampi = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, scriviValore(v)]));

async function chiama(idToken, percorso, opzioni = {}) {
  const risposta = await fetch(`${firebase().documenti}${percorso}`, {
    ...opzioni,
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(ATTESA)
  });
  if (risposta.ok) return risposta.json();
  if (risposta.status === 404) return null;
  const stato = String((await risposta.json().catch(() => null))?.error?.status ?? '');
  if (risposta.status === 401 || risposta.status === 403) throw new AccessoScaduto(stato);
  if (stato === 'FAILED_PRECONDITION' || stato === 'ABORTED' || risposta.status === 409) throw new Conflitto(stato);
  throw new Error(`Firestore ha risposto ${risposta.status}`);
}

/** Il documento della persona, con il momento dell'ultima modifica per scrivere senza pestare i piedi all'app. */
export async function leggiUtente(idToken, uid) {
  const d = await chiama(idToken, `/users/${encodeURIComponent(uid)}`);
  return { dati: leggiCampi(d?.fields), versione: d?.updateTime ?? null };
}

/**
 * Scrive solo i campi indicati di users/{uid}: `{ 'assistants.a1b2': {...} }`; `undefined` cancella il campo.
 * Le parti dopo il punto devono essere semplici (lettere, cifre, _), senza virgolette.
 * Con `versione` scrive solo se nessuno ha cambiato il documento nel frattempo.
 */
export async function scriviUtente(idToken, uid, campi, versione) {
  const fieldPaths = Object.keys(campi);
  const albero = {};
  for (const [percorso, valore] of Object.entries(campi)) {
    if (!/^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*$/.test(percorso)) throw new Error('Percorso non valido');
    if (valore === undefined) continue;
    const parti = percorso.split('.');
    let qui = albero;
    for (const p of parti.slice(0, -1)) qui = qui[p] ??= {};
    qui[parti.at(-1)] = valore;
  }
  const name = `${firebase().documenti.replace(/^https?:\/\/[^/]+\/v1\//, '')}/users/${uid}`;
  const scrittura = { update: { name, fields: scriviCampi(albero) }, updateMask: { fieldPaths }, ...(versione ? { currentDocument: { updateTime: versione } } : {}) };
  await chiama(idToken, ':commit', { method: 'POST', body: JSON.stringify({ writes: [scrittura] }) });
}

/** Documenti di una raccolta della persona tra due date (AAAA-MM-GG), dal più recente. */
export async function leggiRaccolta(idToken, uid, raccolta, { dal, al, massimo }) {
  const confronto = (op, giorno) => ({ fieldFilter: { field: { fieldPath: 'date' }, op, value: { stringValue: giorno } } });
  const righe = await chiama(idToken, `/users/${encodeURIComponent(uid)}:runQuery`, {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: raccolta }],
        where: { compositeFilter: { op: 'AND', filters: [confronto('GREATER_THAN_OR_EQUAL', dal), confronto('LESS_THAN_OR_EQUAL', al)] } },
        orderBy: [{ field: { fieldPath: 'date' }, direction: 'DESCENDING' }],
        limit: massimo
      }
    })
  });
  return (righe ?? []).filter((r) => r.document).map((r) => ({ id: r.document.name.split('/').pop(), ...leggiCampi(r.document.fields) }));
}
