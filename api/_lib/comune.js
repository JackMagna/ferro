// Parti condivise dalle funzioni delle statistiche. I file in _lib non diventano funzioni su Vercel.

export const PAGINE = new Set(['it', 'en', 'es', 'fr', 'de', 'coach', 'scheda', 'novita']);
export const PIATTAFORME = new Set(['android-app', 'android-web', 'ios-pwa', 'ios-web', 'desktop']);

const giornoDiRoma = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' });

/** La data in Italia, come AAAA-MM-GG (il server gira in UTC). */
export function giornoRoma(data = new Date()) {
  const parti = Object.fromEntries(giornoDiRoma.formatToParts(data).map((p) => [p.type, p.value]));
  return `${parti.year}-${parti.month}-${parti.day}`;
}

/** Un hash al mese; produzione e anteprime non si mescolano. */
export const chiaveMese = (mese) => `ferro:conta:${process.env.VERCEL_ENV || 'development'}:${mese}`;

/** Indirizzo e chiave di Upstash, con i nomi messi da Vercel o da Upstash. Null se non configurato. */
export function redisConfig() {
  const e = process.env;
  for (const [url, token] of [
    [e.KV_REST_API_URL, e.KV_REST_API_TOKEN],
    [e.UPSTASH_REDIS_REST_URL, e.UPSTASH_REDIS_REST_TOKEN]
  ]) {
    if (url && token) return { url: url.replace(/\/+$/, ''), token };
  }
  return null;
}

/** Più comandi in un solo invio. Lancia un errore se anche uno solo fallisce. */
export async function redisPipeline({ url, token }, comandi) {
  const risposta = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(comandi),
    signal: AbortSignal.timeout(2500)
  });
  if (!risposta.ok) throw new Error('Redis non risponde');
  const esiti = await risposta.json();
  // Upstash risponde 200 anche quando un comando fallisce: l'errore sta dentro l'elenco
  if (!Array.isArray(esiti) || esiti.length !== comandi.length || esiti.some((x) => !x || x.error)) {
    throw new Error('Redis ha rifiutato un comando');
  }
  return esiti.map((x) => x.result);
}
