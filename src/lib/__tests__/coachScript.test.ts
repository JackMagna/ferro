import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { readCoachLink } from '../coachLink';

/**
 * Prova del menu «Ferro» per Google Sheets (site/coach/Ferro.gs) senza Google: il codice gira in una
 * sandbox con SpreadsheetApp e HtmlService finti, come nell'editor Apps Script dopo «incolla e salva».
 */
const SOURCE = readFileSync(join(__dirname, '../../../site/coach/Ferro.gs'), 'utf8');
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';

function load(tabName = 'Scheda dicembre') {
  const menus: { name: string; items: [string, string][] }[] = [];
  const dialogs: { html: string; title: string; width?: number; height?: number }[] = [];
  const ui = {
    createMenu(name: string) {
      const menu = { name, items: [] as [string, string][] };
      const builder = {
        addItem(label: string, fn: string) { menu.items.push([label, fn]); return builder; },
        addSeparator() { return builder; },
        addToUi() { menus.push(menu); }
      };
      return builder;
    },
    showModalDialog(output: { html: string; width?: number; height?: number }, title: string) {
      dialogs.push({ html: output.html, title, width: output.width, height: output.height });
    }
  };
  const output = (html: string) => {
    const o = {
      html,
      width: undefined as number | undefined,
      height: undefined as number | undefined,
      setWidth(w: number) { o.width = w; return o; },
      setHeight(h: number) { o.height = h; return o; },
      setTitle() { return o; }
    };
    return o;
  };
  const context: Record<string, unknown> = {
    SpreadsheetApp: {
      getUi: () => ui,
      getActiveSpreadsheet: () => ({ getId: () => ID, getActiveSheet: () => ({ getName: () => tabName }) })
    },
    HtmlService: { createHtmlOutput: output },
    encodeURIComponent
  };
  runInNewContext(SOURCE, context);
  return { context: context as Record<string, () => void>, menus, dialogs };
}

describe('menu Ferro per Google Sheets (Ferro.gs)', () => {
  it('dichiara di lavorare solo sul foglio corrente', () => {
    expect(SOURCE).toMatch(/@OnlyCurrentDoc/);
    // niente chiamate verso l'esterno dallo script: il link si costruisce nel foglio
    expect(SOURCE).not.toMatch(/UrlFetchApp|DriveApp|PropertiesService|MailApp|GmailApp/);
  });

  it('aggiunge il menu Ferro all\'apertura del foglio, con funzioni che esistono', () => {
    const { context, menus } = load();
    context.onOpen();
    expect(menus).toHaveLength(1);
    expect(menus[0].name).toBe('Ferro');
    expect(menus[0].items.length).toBeGreaterThan(0);
    for (const [, fn] of menus[0].items) expect(typeof context[fn]).toBe('function');
  });

  it('il link del dialogo è un link della scheda che Ferro riconosce (ID e scheda aperta)', () => {
    const { context, dialogs } = load('Scheda dicembre & co.');
    context.ferroMostraLink();
    expect(dialogs).toHaveLength(1);
    const value = dialogs[0].html.match(/id="link" readonly value="([^"]+)"/)?.[1];
    expect(value).toBeTruthy();
    const link = value!.replace(/&amp;/g, '&');
    expect(link.startsWith('https://palestra-kohl.vercel.app/scheda/?')).toBe(true);
    expect(readCoachLink(link)).toEqual({ sheetId: ID, tab: 'Scheda dicembre & co.' });
    // il nome della scheda va nel testo con i caratteri HTML protetti
    expect(dialogs[0].html).toContain('<b>Scheda dicembre &amp; co.</b>');
    expect(dialogs[0].html).toContain('https://wa.me/?text=');
    expect(dialogs[0].html).toContain('/coach/qrcode.js');
  });

  it('un nome di scheda con virgolette o tag non rompe il dialogo', () => {
    const { context, dialogs } = load('"><script>alert(1)</script>');
    context.ferroMostraLink();
    expect(dialogs[0].html).not.toContain('<script>alert(1)</script>');
  });

  it('la pagina per i coach riceve ID e scheda', () => {
    const { context, dialogs } = load('Forza');
    context.ferroPaginaCoach();
    expect(dialogs[0].html).toContain(`https://palestra-kohl.vercel.app/coach/?id=${ID}&amp;tab=Forza`);
  });
});
