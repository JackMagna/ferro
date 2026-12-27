// Indirizzi e impostazioni del collegamento con gli assistenti (MCP). Nessun segreto qui: la chiave arriva da FERRO_MCP_KEY.

export const LETTURA = 'ferro.lettura';
export const PROPOSTE = 'ferro.proposte';
export const AMBITI = [LETTURA, PROPOSTE];

/** Emulatori Firebase: solo sul computer di chi sviluppa, mai su Vercel. */
const emulatore = () => process.env.FERRO_MCP_EMULATOR === '1' && !process.env.VERCEL;

/** L'indirizzo del sito, fisso in produzione: non si ricava dalle intestazioni della richiesta, che può scrivere chiunque. */
export function sito() {
  const e = process.env;
  if (e.VERCEL_ENV === 'preview') return `https://${e.VERCEL_BRANCH_URL || e.VERCEL_URL}`;
  if (emulatore() && e.FERRO_MCP_SITE) return e.FERRO_MCP_SITE;
  return 'https://ferroworkout.com';
}
export const risorsa = () => `${sito()}/mcp`;

export function firebase() {
  const e = process.env;
  if (emulatore()) {
    return {
      chiave: 'demo-key',
      accesso: 'http://127.0.0.1:9099/securetoken.googleapis.com/v1/token',
      documenti: 'http://127.0.0.1:8080/v1/projects/demo-ferro/databases/(default)/documents'
    };
  }
  const progetto = e.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0984682805';
  return {
    chiave: e.VITE_FIREBASE_API_KEY || '',
    accesso: 'https://securetoken.googleapis.com/v1/token',
    documenti: `https://firestore.googleapis.com/v1/projects/${progetto}/databases/${e.VITE_FIREBASE_DATABASE_ID || '(default)'}/documents`
  };
}

/** La chiave che cifra i gettoni (32 byte in base64url), o null se manca o è sbagliata: allora il collegamento resta spento. */
export function chiaveGettoni() {
  const byte = Buffer.from(process.env.FERRO_MCP_KEY || '', 'base64url');
  return byte.length === 32 ? new Uint8Array(byte) : null;
}

export const configurato = () => !!chiaveGettoni() && !!firebase().chiave;

export const json = (corpo, stato = 200, intestazioni = {}) =>
  new Response(JSON.stringify(corpo), {
    status: stato,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...intestazioni }
  });
