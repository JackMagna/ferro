// https://ferroworkout.com/mcp: il collegamento tra Ferro e Claude, ChatGPT o Gemini (Model Context Protocol, senza sessioni).
import { createMcpHandler } from '@modelcontextprotocol/server';
import { AMBITI, configurato, json, sito } from './_lib/mcp/config.js';
import { chiChiama } from './_lib/mcp/oauth.js';
import { creaServer } from './_lib/mcp/strumenti.js';

const gestore = createMcpHandler((ctx) => creaServer(ctx.authInfo.extra), {
  maxRequestBodySize: 256 * 1024,
  onerror: (e) => console.error('[mcp]', e.message)
});

export default {
  async fetch(request) {
    if (!configurato()) return json({ error: 'temporarily_unavailable' }, 503);
    let chi;
    try {
      chi = await chiChiama(request);
    } catch (e) {
      console.error('[mcp] permesso:', e instanceof Error ? e.message : 'errore');
      return json({ error: 'temporarily_unavailable' }, 503, { 'Retry-After': '5' });
    }
    if (!chi) {
      const scaduto = request.headers.has('authorization') ? ', error="invalid_token"' : '';
      return json({ error: scaduto ? 'invalid_token' : 'unauthorized' }, 401, {
        'WWW-Authenticate': `Bearer resource_metadata="${sito()}/.well-known/oauth-protected-resource/mcp", scope="${AMBITI.join(' ')}"${scaduto}`
      });
    }
    return gestore.fetch(request, { authInfo: { token: '', clientId: chi.nome, scopes: [], extra: chi } });
  }
};
