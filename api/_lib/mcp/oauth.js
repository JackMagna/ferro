// Accesso OAuth 2.1 per il collegamento con Claude, ChatGPT e Gemini: codice con PKCE, gettoni cifrati, rinnovo a rotazione.
// Il permesso sta in users/{uid}.assistants.{id}: se la persona lo toglie da Ferro, ogni richiesta successiva è rifiutata.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AMBITI, LETTURA, PROPOSTE, configurato, json, risorsa, sito } from './config.js';
import { AccessoScaduto, Conflitto, accessoFirebase, leggiUtente, scriviUtente } from './firebase.js';
import { cifra, decifra } from './gettoni.js';

/** Solo le schede ufficiali (claude.ai/oauth/…, chatgpt.com/oauth/…), con chi c'è dietro: così nessun altro può presentarsi con una pagina di consenso di Ferro. */
const HOST_AMMESSI = new Map([['claude.ai', 'Anthropic'], ['claude.com', 'Anthropic'], ['chatgpt.com', 'OpenAI']]);
/** Le due schede stabili dei siti: servono alla registrazione, e se la loro pagina non risponde al nostro server. */
const SCHEDE = new Map([
  ['https://claude.ai/oauth/mcp-oauth-client-metadata', { nome: 'Claude', ritorni: ['https://claude.ai/api/mcp/auth_callback'] }],
  ['https://chatgpt.com/oauth/client.json', { nome: 'ChatGPT', ritorni: ['https://chatgpt.com/connector_platform_oauth_redirect'] }]
]);
/** Gemini non ha una scheda pubblica: si registra, e lo si riconosce dall'indirizzo di ritorno. */
const GEMINI = 'gemini';
const VITA_CODICE = 120;
const VITA_RINNOVO = 180 * 24 * 3600;
const MASSIMO_COLLEGAMENTI = 10;
/** Se la risposta di un rinnovo si perde, il gettone appena sostituito vale ancora per poco. */
const TOLLERANZA = 60_000;

const errore = (codice, descrizione, stato = 400) => json({ error: codice, error_description: descrizione }, stato);
class Rifiuto extends Error {}

/* ---------- scoperta ---------- */

export const metadatiRisorsa = () => ({
  resource: risorsa(),
  authorization_servers: [sito()],
  scopes_supported: AMBITI,
  bearer_methods_supported: ['header'],
  resource_name: 'Ferro'
});

export const metadatiServer = () => ({
  issuer: sito(),
  authorization_endpoint: `${sito()}/collega/`,
  token_endpoint: `${sito()}/api/oauth/token`,
  registration_endpoint: `${sito()}/api/oauth/registra`,
  revocation_endpoint: `${sito()}/api/oauth/revoca`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code', 'refresh_token'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  revocation_endpoint_auth_methods_supported: ['none'],
  scopes_supported: AMBITI,
  client_id_metadata_document_supported: true,
  authorization_response_iss_parameter_supported: true
});

/* ---------- applicazione che chiede l'accesso ---------- */

const memoria = new Map();

/** Legge la scheda pubblica dell'applicazione (Client ID Metadata Document). Lancia Rifiuto se non è ammessa. */
export async function leggiCliente(id) {
  if (id === GEMINI) return { id, nome: 'Gemini', fornitore: 'Google', ritorni: [] };
  let url;
  try {
    url = new URL(String(id));
  } catch {
    throw new Rifiuto('client_id non valido');
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !HOST_AMMESSI.has(url.hostname) || !url.pathname.startsWith('/oauth/') || url.href !== id) throw new Rifiuto('Applicazione non ammessa');
  const salvato = memoria.get(id);
  if (salvato && Date.now() - salvato.quando < 3600_000) return salvato.cliente;
  const fornitore = HOST_AMMESSI.get(url.hostname);
  const risposta = await fetch(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000) }).catch(() => null);
  if (!risposta?.ok) {
    const nota = SCHEDE.get(id);
    if (nota) return { id, fornitore, ...nota };
    throw new Rifiuto('Scheda dell’applicazione non trovata');
  }
  const testo = await risposta.text();
  let d = null;
  try {
    d = testo.length <= 20_000 ? JSON.parse(testo) : null;
  } catch {
    /* non è JSON */
  }
  if (d?.client_id !== id || !Array.isArray(d.redirect_uris)) throw new Rifiuto('Scheda dell’applicazione non valida');
  const cliente = { id, fornitore, nome: String(d.client_name || fornitore).slice(0, 60), ritorni: d.redirect_uris.filter((u) => typeof u === 'string') };
  if (memoria.size > 20) memoria.clear();
  memoria.set(id, { cliente, quando: Date.now() });
  return cliente;
}

const locale = (u) => u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');

/**
 * Il ritorno che Google crea per ogni persona e per ogni server aggiunto a Gemini: …/r/user_bound_custom-mcp-<account>-ferroworkout_com.
 * Si controlla tutto il percorso: sugli stessi indirizzi, con un altro nome, può farsi mandare i codici chiunque abbia un progetto Google,
 * e con un altro sito in fondo il codice finirebbe al server di qualcun altro.
 */
function ritornoGemini(ritorno) {
  const [, server] = /^https:\/\/oauth-redirect(?:-sandbox|-test)?\.googleusercontent\.com\/[ra]\/user_bound_custom-mcp-[A-Za-z0-9]{1,64}-([\w-]{1,200})$/.exec(ritorno) ?? [];
  return server === new URL(sito()).hostname.replaceAll('.', '_');
}

/** Uguale a uno di quelli dichiarati; per un programma sul computer (Claude Code) la porta può cambiare (RFC 8252). */
export function ritornoAmmesso(cliente, ritorno) {
  if (cliente.id === GEMINI) return ritornoGemini(ritorno);
  if (cliente.ritorni.includes(ritorno)) return true;
  try {
    const u = new URL(ritorno);
    if (!locale(u) || u.username || u.password || u.hash || u.search) return false;
    return cliente.ritorni.some((r) => {
      const d = new URL(r);
      return locale(d) && d.hostname === u.hostname && d.pathname === u.pathname;
    });
  } catch {
    return false;
  }
}

/** Controlla la richiesta di collegamento, uguale per la pagina di consenso e per l'approvazione. */
async function controllaRichiesta(p) {
  const cliente = await leggiCliente(p.client_id);
  if (typeof p.redirect_uri !== 'string' || !ritornoAmmesso(cliente, p.redirect_uri)) throw new Rifiuto('Indirizzo di ritorno non ammesso');
  if (p.response_type !== 'code') throw new Rifiuto('response_type non ammesso');
  if (p.code_challenge_method !== 'S256' || !/^[\w-]{43}$/.test(p.code_challenge ?? '')) throw new Rifiuto('PKCE mancante');
  if (p.resource && p.resource !== risorsa()) throw new Rifiuto('Risorsa sconosciuta');
  if (typeof p.state === 'string' && p.state.length > 4000) throw new Rifiuto('state troppo lungo');
  return cliente;
}

const indisponibile = () => errore('temporarily_unavailable', 'Il collegamento non è ancora attivo su questo sito.', 503);

/** Errori comuni a tutte le azioni: i motivi interni restano nei registri, senza gettoni. */
async function protetto(fn) {
  if (!configurato()) return indisponibile();
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Rifiuto) return errore('invalid_request', e.message);
    console.error('[mcp] accesso:', e instanceof Error ? e.message : 'errore');
    return errore('temporarily_unavailable', 'Riprova tra poco.', 503);
  }
}

/**
 * POST: registrazione (RFC 7591), che Gemini pretende. Non si salva niente e non si crea nessuna applicazione nuova:
 * dagli indirizzi di ritorno si riconosce una di quelle ammesse e si risponde con il suo client_id, sempre lo stesso.
 */
export const registra = (request) => protetto(async () => {
  const testo = await request.text();
  let d = null;
  try {
    d = testo.length <= 20_000 ? JSON.parse(testo) : null;
  } catch {
    /* non è JSON */
  }
  const ritorni = d?.redirect_uris;
  if (!Array.isArray(ritorni) || !ritorni.length || ritorni.length > 20 || !ritorni.every((u) => typeof u === 'string')) return errore('invalid_client_metadata', 'redirect_uris mancante');
  const id = ritorni.every(ritornoGemini) ? GEMINI : [...SCHEDE].find(([, s]) => ritorni.every((u) => s.ritorni.includes(u)))?.[0];
  if (!id) return errore('invalid_redirect_uri', 'Ferro si collega solo a Claude, ChatGPT e Gemini');
  return json({
    client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: ritorni,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none'
  }, 201);
});

/** GET: chi chiede l'accesso, per la pagina di consenso. */
export const cliente = (request) => protetto(async () => {
  const p = Object.fromEntries(new URL(request.url).searchParams);
  const c = await controllaRichiesta(p);
  const ritorno = new URL(p.redirect_uri);
  return json({ nome: c.nome, fornitore: c.fornitore, ritorno: ritorno.host, locale: locale(ritorno) });
});

/** POST dalla pagina di consenso, dopo il tocco su «Collega»: salva il permesso e restituisce l'indirizzo con il codice. */
export const approva = (request) => protetto(async () => {
  const origine = request.headers.get('origin');
  if (origine !== sito()) return errore('access_denied', 'Richiesta da un altro sito', 403);
  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) return errore('invalid_request', 'Serve JSON', 415);
  const corpo = await request.json().catch(() => null);
  if (!corpo?.richiesta || typeof corpo.rinnovo !== 'string') return errore('invalid_request', 'Dati mancanti');
  const p = corpo.richiesta;
  const c = await controllaRichiesta(p);
  let accesso;
  try {
    accesso = await accessoFirebase(corpo.rinnovo);
  } catch (e) {
    if (e instanceof AccessoScaduto) return errore('access_denied', 'Accesso a Ferro scaduto: esci, rientra e riprova.', 401);
    throw e;
  }
  const { dati } = await leggiUtente(accesso.idToken, accesso.uid);
  const id = `a${randomBytes(9).toString('hex')}`;
  const adesso = Date.now();
  // via i collegamenti mai completati e, oltre il massimo, i più vecchi
  const vecchi = Object.entries(dati.assistants ?? {}).sort(([, a], [, b]) => (b?.lastAt ?? 0) - (a?.lastAt ?? 0));
  const via = vecchi.filter(([, a], i) => i >= MASSIMO_COLLEGAMENTI - 1 || (!a?.seq && adesso - (a?.at ?? 0) > 3600_000)).map(([k]) => k);
  await scriviUtente(accesso.idToken, accesso.uid, {
    ...Object.fromEntries(via.filter((k) => /^a[0-9a-f]+$/.test(k)).map((k) => [`assistants.${k}`, undefined])),
    [`assistants.${id}`]: {
      name: c.nome, client: c.id, at: adesso, lastAt: adesso, seq: 0,
      health: corpo.salute === true, propose: corpo.proposte === true, tz: fusoValido(corpo.fuso)
    }
  });
  const codice = await cifra('codice', { u: accesso.uid, a: id, r: accesso.rinnovo, c: c.id, d: p.redirect_uri, s: p.code_challenge }, VITA_CODICE);
  const ritorno = new URL(p.redirect_uri);
  ritorno.searchParams.set('code', codice);
  if (typeof p.state === 'string') ritorno.searchParams.set('state', p.state);
  ritorno.searchParams.set('iss', sito());
  return json({ vai: ritorno.href });
});

export function fusoValido(fuso) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: String(fuso || 'Europe/Rome') }).resolvedOptions().timeZone;
  } catch {
    return 'Europe/Rome';
  }
}

/* ---------- gettoni ---------- */

const uguali = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Porta avanti il contatore del permesso. `attesi(seq, permesso)` dice se il gettone presentato vale ancora. */
async function avanza(accesso, id, valuta) {
  for (let giro = 0; ; giro++) {
    const { dati, versione } = await leggiUtente(accesso.idToken, accesso.uid);
    const permesso = dati.assistants?.[id];
    if (!permesso) return null;
    const seq = valuta(permesso);
    if (seq === null) {
      // gettone già usato: può averlo copiato qualcuno, il collegamento si chiude
      await scriviUtente(accesso.idToken, accesso.uid, { [`assistants.${id}`]: undefined });
      return null;
    }
    if (seq === permesso.seq) return { permesso, seq };
    try {
      await scriviUtente(accesso.idToken, accesso.uid, { [`assistants.${id}.seq`]: seq, [`assistants.${id}.lastAt`]: Date.now() }, versione);
      return { permesso, seq };
    } catch (e) {
      // l'app ha scritto nel frattempo: si rilegge e si riprova
      if (!(e instanceof Conflitto) || giro >= 4) throw e;
    }
  }
}

async function rilascia(accesso, id, clienteId, { permesso, seq }) {
  const secondi = Math.max(60, accesso.secondi - 60);
  return json({
    access_token: await cifra('accesso', { u: accesso.uid, a: id, t: accesso.idToken }, secondi),
    token_type: 'Bearer',
    expires_in: secondi,
    refresh_token: await cifra('rinnovo', { u: accesso.uid, a: id, r: accesso.rinnovo, c: clienteId, n: seq }, VITA_RINNOVO),
    scope: permesso.propose ? `${LETTURA} ${PROPOSTE}` : LETTURA
  });
}

const nonValido = () => errore('invalid_grant', 'Collegamento scaduto o revocato: ricollega Ferro.');

/** POST: scambia il codice, o rinnova l'accesso. */
export const token = (request) => protetto(async () => {
  const p = new URLSearchParams(await request.text());
  const tipo = p.get('grant_type');
  if (p.get('resource') && p.get('resource') !== risorsa()) return errore('invalid_target', 'Risorsa sconosciuta');
  if (tipo !== 'authorization_code' && tipo !== 'refresh_token') return errore('unsupported_grant_type', 'Tipo di richiesta non ammesso');
  const nuovo = tipo === 'authorization_code';
  const g = await decifra(nuovo ? 'codice' : 'rinnovo', p.get(nuovo ? 'code' : 'refresh_token'));
  if (!g || g.c !== p.get('client_id')) return nonValido();
  if (nuovo) {
    const prova = p.get('code_verifier') ?? '';
    if (g.d !== p.get('redirect_uri') || !/^[\w.~-]{43,128}$/.test(prova) || !uguali(createHash('sha256').update(prova).digest('base64url'), g.s)) return nonValido();
  }
  try {
    const accesso = await accessoFirebase(g.r);
    if (accesso.uid !== g.u) return nonValido();
    const esito = await avanza(accesso, g.a, (permesso) => {
      if (nuovo) return permesso.seq === 0 ? 1 : null;
      // Google continua a usare il primo gettone e chiede di non cambiarlo: resta valido finché non scade o la persona scollega
      if (g.c === GEMINI) return permesso.seq;
      if (g.n === permesso.seq) return permesso.seq + 1;
      return g.n === permesso.seq - 1 && Date.now() - permesso.lastAt < TOLLERANZA ? permesso.seq : null;
    });
    return esito ? await rilascia(accesso, g.a, g.c, esito) : nonValido();
  } catch (e) {
    if (e instanceof AccessoScaduto) return nonValido();
    throw e;
  }
});

/** POST: scollega (RFC 7009). Risponde sempre 200, anche se il gettone non vale più. */
export const revoca = (request) => protetto(async () => {
  const g = await decifra('rinnovo', new URLSearchParams(await request.text()).get('token'));
  if (g) {
    try {
      const accesso = await accessoFirebase(g.r);
      await scriviUtente(accesso.idToken, accesso.uid, { [`assistants.${g.a}`]: undefined });
    } catch (e) {
      if (!(e instanceof AccessoScaduto)) throw e;
    }
  }
  return json({});
});

/* ---------- richieste MCP ---------- */

/**
 * Chi sta chiamando e con quali permessi, o null se deve (ri)collegarsi.
 * Il permesso si rilegge a ogni richiesta: revoca e consenso valgono subito.
 */
export async function chiChiama(request) {
  const g = await decifra('accesso', /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1]);
  if (!g) return null;
  try {
    const { dati } = await leggiUtente(g.t, g.u);
    const permesso = dati.assistants?.[g.a];
    if (!permesso) return null;
    return {
      uid: g.u, idToken: g.t, dati,
      nome: permesso.name,
      // i dati sulla salute vogliono due sì: quello di Ferro e quello dato a questo collegamento
      salute: permesso.health === true && dati.consent?.health?.version >= 1,
      proposte: permesso.propose === true,
      fuso: fusoValido(permesso.tz)
    };
  } catch (e) {
    if (e instanceof AccessoScaduto) return null;
    throw e;
  }
}
