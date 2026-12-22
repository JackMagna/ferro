import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** I dati strutturati ripetono descrizione e domande della pagina: se cambiano, va rilanciato scripts/site-structured-data.mjs. */
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

describe('dati strutturati del sito', () => {
  it.each(['', 'en/', 'es/', 'fr/', 'de/'])('/%s allineati alla pagina', (path) => {
    const html = readFileSync(join(__dirname, '../../../site', path, 'index.html'), 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)];
    expect(blocks).toHaveLength(1);
    const graph: Array<Record<string, any>> = JSON.parse(blocks[0][1])['@graph'];
    const app = graph.find((n) => n['@type'] === 'SoftwareApplication')!;
    const faq = graph.find((n) => n['@type'] === 'FAQPage')!;

    expect(app.url).toBe(html.match(/<link rel="canonical" href="([^"]+)"/)![1]);
    expect(app.description).toBe(plain(html.match(/<meta name="description" content="([^"]*)"/)![1]));
    const questions = [...html.matchAll(/<details><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/gs)];
    expect(faq.mainEntity.map((q: any) => [q.name, q.acceptedAnswer.text])).toEqual(questions.map(([, q, a]) => [plain(q), plain(a)]));
  });
});
