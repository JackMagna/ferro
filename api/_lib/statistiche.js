// I numeri per la pagina riservata: contatori degli ultimi 13 mesi e scaricamenti degli APK da GitHub.
import { PAGINE, PIATTAFORME, chiaveMese, giornoRoma, redisConfig, redisPipeline } from './comune.js';
import { uidDalToken } from './token.js';

const MESI = 13;
const RILASCI = 'https://api.github.com/repos/JackMagna/ferro/releases?per_page=100';
const DURATA_CACHE = 10 * 60 * 1000;

/** Gli ultimi 13 mesi (AAAA-MM) fino a quello di `oggi`, dal più vecchio. */
function ultimiMesi(oggi) {
  const anno = Number(oggi.slice(0, 4));
  const mese = Number(oggi.slice(5, 7));
  return Array.from({ length: MESI }, (_, i) => new Date(Date.UTC(anno, mese - MESI + i, 1)).toISOString().slice(0, 7));
}

/** Aggiunge a `giorni` i campi «GG:tipo:pagina» di un mese (HGETALL: campo, valore, campo, valore…). */
function aggiungiMese(giorni, mese, piatto) {
  for (let i = 0; i + 1 < piatto.length; i += 2) {
    const [dd, tipo, p] = String(piatto[i]).split(':');
    const valore = Number(piatto[i + 1]);
    const sito = (tipo === 'visita' || tipo === 'scarica') && PAGINE.has(p);
    const app = (tipo === 'g' || tipo === 's' || tipo === 'm' || tipo === 'n') && PIATTAFORME.has(p);
    if (!/^\d\d$/.test(dd) || !(sito || app) || !(valore > 0)) continue;
    const giorno = `${mese}-${dd}`;
    if (!giorni.has(giorno)) giorni.set(giorno, { giorno, visite: {}, scarichi: {}, app: { g: {}, s: {}, m: {}, n: {} } });
    const riga = giorni.get(giorno);
    const gruppo = app ? riga.app[tipo] : tipo === 'visita' ? riga.visite : riga.scarichi;
    gruppo[p] = valore;
  }
}

async function leggiContatori(oggi) {
  const redis = redisConfig();
  if (!redis) return { contatore: 'non-configurato', giorni: [] };
  try {
    const mesi = ultimiMesi(oggi);
    const esiti = await redisPipeline(redis, mesi.map((m) => ['HGETALL', chiaveMese(m)]));
    const giorni = new Map();
    esiti.forEach((piatto, i) => aggiungiMese(giorni, mesi[i], piatto ?? []));
    return { contatore: 'ok', giorni: [...giorni.values()].sort((a, b) => a.giorno.localeCompare(b.giorno)) };
  } catch {
    return { contatore: 'errore', giorni: [] };
  }
}

let cacheGithub = null;

/** Scaricamenti degli APK per versione, tenuti in memoria 10 minuti. Null se GitHub non risponde. */
async function scaricamentiGithub() {
  if (cacheGithub && Date.now() - cacheGithub.quando < DURATA_CACHE) return cacheGithub.dati;
  try {
    const risposta = await fetch(RILASCI, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ferro-statistiche' },
      signal: AbortSignal.timeout(4000)
    });
    if (!risposta.ok) return null;
    const dati = (await risposta.json()).flatMap((r) => {
      const apk = (r.assets ?? []).filter((a) => a.name.endsWith('.apk'));
      if (!apk.length || !r.published_at) return [];
      return [{ versione: r.tag_name, data: giornoRoma(new Date(r.published_at)), scaricati: apk.reduce((somma, a) => somma + a.download_count, 0) }];
    });
    cacheGithub = { quando: Date.now(), dati };
    return dati;
  } catch {
    return null;
  }
}

const rispondi = (status, corpo, altre) => Response.json(corpo, { status, headers: { 'Cache-Control': 'private, no-store', ...altre } });

/** `jwks` si passa solo nei test. */
export async function gestisciStatistiche(request, jwks) {
  if (request.method !== 'GET') return rispondi(405, { errore: 'metodo' }, { Allow: 'GET' });
  let uid;
  try {
    uid = await uidDalToken(request, jwks);
  } catch {
    return rispondi(503, { errore: 'chiavi-google' });
  }
  if (!uid) return rispondi(401, { errore: 'accesso' });
  const proprietario = process.env.STATS_OWNER_UID?.trim();
  if (!proprietario) return rispondi(403, { errore: 'proprietario-non-impostato' });
  if (uid !== proprietario) return rispondi(403, { errore: 'riservata' });

  const oggi = giornoRoma();
  const [contatori, github] = await Promise.all([leggiContatori(oggi), scaricamentiGithub()]);
  return rispondi(200, { oggi, ...contatori, github });
}
