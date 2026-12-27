// /api/oauth/*: scoperta, consenso e gettoni del collegamento con Claude, ChatGPT e Gemini (vedi api/_lib/mcp/oauth.js).
// Gli indirizzi /.well-known/… arrivano qui con le riscritture di vercel.json.
import { json } from '../_lib/mcp/config.js';
import { approva, cliente, metadatiRisorsa, metadatiServer, registra, revoca, token } from '../_lib/mcp/oauth.js';

const pubblico = { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*' };
const AZIONI = {
  risorsa: ['GET', () => json(metadatiRisorsa(), 200, pubblico)],
  server: ['GET', () => json(metadatiServer(), 200, pubblico)],
  registra: ['POST', registra],
  cliente: ['GET', cliente],
  approva: ['POST', approva],
  token: ['POST', token],
  revoca: ['POST', revoca]
};

/** Dopo una riscrittura l'indirizzo può essere ancora quello di partenza. */
function azioneDi(percorso) {
  if (percorso.startsWith('/.well-known/oauth-protected-resource')) return 'risorsa';
  if (percorso.startsWith('/.well-known/oauth-authorization-server')) return 'server';
  return percorso.replace(/\/+$/, '').split('/').pop();
}

export default {
  async fetch(request) {
    const nome = azioneDi(new URL(request.url).pathname);
    if (!Object.hasOwn(AZIONI, nome)) return json({ error: 'not_found' }, 404);
    const [metodo, fn] = AZIONI[nome];
    if (request.method !== metodo) return json({ error: 'method_not_allowed' }, 405, { Allow: metodo });
    return fn(request);
  }
};
