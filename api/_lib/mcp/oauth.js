// Accesso OAuth 2.1 per il collegamento con Claude: codice con PKCE, gettoni cifrati, rinnovo a rotazione.
// Il permesso sta in users/{uid}.assistants.{id}: se la persona lo toglie da Ferro, ogni richiesta successiva è rifiutata.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AMBITI, LETTURA, PROPOSTE, configurato, json, risorsa, sito } from './config.js';
import { AccessoScaduto, Conflitto, accessoFirebase, leggiUtente, scriviUtente } from './firebase.js';
import { cifra, decifra } from './gettoni.js';

/** Solo le schede ufficiali di Claude (claude.ai/oauth/…): niente registrazione libera, così nessun altro può presentarsi con una pagina di consenso di Ferro. */
const HOST_AMMESSI = new Set(['claude.ai', 'claude.com']);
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
  let url;
  try {
    url = new URL(String(id));
  } catch {
    throw new Rifiuto('client_id non valido');
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash || !HOST_AMMESSI.has(url.hostname) || !url.pathname.startsWith('/oauth/') || url.href !== id) throw new Rifiuto('Applicazione non ammessa');
  const salvato = memoria.get(id);
  if (salvato && Date.now() - salvato.quando < 3600_000) return salvato.cliente;
  const risposta = await fetch(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!risposta.ok) throw new Rifiuto('Scheda dell’applicazione non trovata');
  const testo = await risposta.text();
  let d = null;
  try {
    d = testo.length <= 20_000 ? JSON.parse(testo) : null;
  } catch {
    /* non è JSON */
  }
  if (d?.client_id !== id || !Array.isArray(d.redirect_uris)) throw new Rifiuto('Scheda dell’applicazione non valida');
  const cliente = { id, nome: String(d.client_name || 'Claude').slice(0, 60), ritorni: d.redirect_uris.filter((u) => typeof u === 'string') };
  if (memoria.size > 20) memoria.clear();
  memoria.set(id, { cliente, quando: Date.now() });
  return cliente;
}

const locale = (u) => u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');

/** Uguale a uno di quelli dichiarati; per un programma sul computer (Claude Code) la porta può cambiare (RFC 8252). */
export function ritornoAmmesso(cliente, ritorno) {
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
  if (typeof p.state === 'string' && p.state.length > 2000) throw new Rifiuto('state troppo lungo');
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

/** GET: chi chiede l'accesso, per la pagina di consenso. */
export const cliente = (request) => protetto(async () => {
  const p = Object.fromEntries(new URL(request.url).searchParams);
  const c = await controllaRichiesta(p);
  const ritorno = new URL(p.redirect_uri);
  return json({ nome: c.nome, ritorno: ritorno.host, locale: locale(ritorno) });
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
