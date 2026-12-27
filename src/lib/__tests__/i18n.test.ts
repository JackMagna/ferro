import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DICTIONARIES, detectLang } from '../i18n';
import { ACCENTS, DIGITS, MODES, THEMES } from '../theme';
import { DND_PEOPLE, DND_PROFILES } from '../dnd';
import { BADGES } from '../goals';
import { SOUND_PACKS } from '../soundPacks';
import { SECTION_LABELS } from '../../data/defaultProgram';
import { parsePrescription } from '../prescription';

/** Tutti i testi passati a t('…') o t("…") nel codice dell'app. */
function sourceKeys(dir = 'src'): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== '__tests__' && name !== 'i18n') out.push(...sourceKeys(p)); continue; }
    if (!/\.tsx?$/.test(name)) continue;
    const src = readFileSync(p, 'utf8');
    for (const m of src.matchAll(/\bt\((?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) out.push((m[1] ?? m[2]).replace(/\\n/g, '\n').replace(/\\'/g, "'"));
  }
  return out;
}
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('traduzioni', () => {
  const keys = [...new Set([...sourceKeys(), ...Object.values(SECTION_LABELS), 'Programma palestra', ...THEMES.flatMap((th) => [th.label, th.hint]), ...[MODES, ACCENTS, DIGITS, SOUND_PACKS, BADGES, DND_PROFILES, DND_PEOPLE].flatMap((list) => list.map((o) => o.label))])];

  it.each(Object.keys(DICTIONARIES))('%s: ogni testo dell’app è tradotto, con le stesse variabili', (code) => {
    const dict = DICTIONARIES[code as keyof typeof DICTIONARIES];
    expect(keys.filter((k) => !(k in dict))).toEqual([]);
    expect(keys.filter((k) => k in dict && vars(k) !== vars(dict[k]))).toEqual([]);
  });

  it.each(Object.keys(DICTIONARIES))('%s: «aumento peso» tradotto si legge come in italiano', (code) => {
    const text = DICTIONARIES[code as keyof typeof DICTIONARIES]['AUMENTO PESO'];
    expect(parsePrescription(`3X8 ${text}`)).toEqual(parsePrescription('3X8 AUMENTO PESO'));
  });

  it('sceglie la lingua salvata, poi quella del telefono, poi l’inglese', () => {
    expect(detectLang('fr', ['it-IT'])).toBe('fr');
    expect(detectLang(null, ['de-AT', 'en'])).toBe('de');
    expect(detectLang(null, ['pt-BR'])).toBe('en');
    expect(detectLang('xx', ['it'])).toBe('it');
  });
});
