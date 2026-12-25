// Conta un evento del sito o dell'app: solo totali per giorno. IP e user agent non si salvano né si scrivono nei registri.
import { PAGINE, PIATTAFORME, chiaveMese, giornoRoma, redisConfig, redisPipeline } from './comune.js';

const ORIGINI = new Set([
  'https://ferroworkout.com',
  'https://www.ferroworkout.com',
  'https://palestra-kohl.vercel.app',
  'https://localhost' // app Android (Capacitor)
]);
const MASSIMO_BYTE = 200;
// «cubot» è una marca di telefoni, non un robot
const ROBOT = /(?<!cu)bot|crawl|spider|slurp|lighthouse|headless|pagespeed|facebookexternalhit/i;
const EVENTI_SITO = new Set(['visita', 'scarica']);

function origineAmmessa(request) {
  const origine = request.headers.get('origin');
  if (!origine) return null;
  if (ORIGINI.has(origine)) return origine;
  if (process.env.VERCEL_ENV === 'production') return null;
  // anteprime e prove in locale: la pagina e la funzione stanno sullo stesso host
  try {
    return new URL(origine).host === new URL(request.url).host ? origine : null;
  } catch {
    return null;
  }
}

/** Legge il corpo fermandosi appena supera il limite. Null se è troppo grande. */
async function leggiCorpo(request) {
  if (!request.body) return '';
  const lettore = request.body.getReader();
  const decodifica = new TextDecoder();
  let testo = '';
  let byte = 0;
  for (;;) {
    const { done, value } = await lettore.read();
    if (done) return testo + decodifica.decode();
    byte += value.byteLength;
    if (byte > MASSIMO_BYTE) {
      await lettore.cancel();
      return null;
    }
    testo += decodifica.decode(value, { stream: true });
  }
}

const haSolo = (oggetto, campi) => {
  const chiavi = Object.keys(oggetto);
  return chiavi.length === campi.length && chiavi.every((k) => campi.includes(k));
};
const zeroUno = (v) => v === 0 || v === 1;

/** I contatori da aumentare («tipo:pagina»), oppure null se il messaggio non è valido. */
function contatori(testo) {
  let dati;
  try {
    dati = JSON.parse(testo);
  } catch {
    return null;
  }
  if (!dati || typeof dati !== 'object' || Array.isArray(dati)) return null;
  const { e, p, s, m, n } = dati;
  if (EVENTI_SITO.has(e)) return haSolo(dati, ['e', 'p']) && PAGINE.has(p) ? [`${e}:${p}`] : null;
  if (e !== 'app' || !haSolo(dati, ['e', 'p', 's', 'm', 'n']) || !PIATTAFORME.has(p) || ![s, m, n].every(zeroUno)) return null;
  return ['g', s && 's', m && 'm', n && 'n'].filter(Boolean).map((tipo) => `${tipo}:${p}`);
}

export async function gestisciConta(request) {
  const origine = origineAmmessa(request);
  const intestazioni = { Vary: 'Origin', ...(origine && { 'Access-Control-Allow-Origin': origine }) };
  const rispondi = (status, altre) => new Response(null, { status, headers: { ...intestazioni, ...altre } });

  if (request.method !== 'POST' && request.method !== 'OPTIONS') return rispondi(405, { Allow: 'POST, OPTIONS' });
  if (!origine) return rispondi(403);
  if (request.method === 'OPTIONS') {
    return rispondi(204, {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400'
    });
  }
  if (ROBOT.test(request.headers.get('user-agent') ?? '')) return rispondi(204);

  let testo;
  try {
    testo = await leggiCorpo(request);
  } catch {
    return rispondi(400);
  }
  const daContare = testo === null ? null : contatori(testo);
  if (!daContare) return rispondi(400);

  const redis = redisConfig();
  if (!redis) return rispondi(503);
  const giorno = giornoRoma();
  const chiave = chiaveMese(giorno.slice(0, 7));
  try {
    await redisPipeline(redis, daContare.map((c) => ['HINCRBY', chiave, `${giorno.slice(8)}:${c}`, 1]));
  } catch (errore) {
    // tempo scaduto: di solito Redis ha contato lo stesso, e un nuovo invio conterebbe due volte
    if (errore?.name === 'TimeoutError') return rispondi(204);
    return rispondi(503);
  }
  return rispondi(204);
}
