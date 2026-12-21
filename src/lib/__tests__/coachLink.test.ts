import { describe, expect, it } from 'vitest';
import {
  buildCoachLink,
  clearPendingCoachLink,
  findCoachLink,
  loadPendingCoachLink,
  readCoachLink,
  savePendingCoachLink,
  sheetIdFrom,
  withoutCoachParams
} from '../coachLink';

// ID inventato, della stessa forma di quelli veri (44 caratteri)
const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${ID}/edit#gid=0`;

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
  removeItem(k: string) { this.data.delete(k); }
}
const storage = () => new MemoryStorage() as unknown as Storage;

describe('link della scheda del coach', () => {
  it("prende l'ID dal link del foglio o dall'ID nudo", () => {
    expect(sheetIdFrom(SHEET_URL)).toBe(ID);
    expect(sheetIdFrom(`  ${ID} `)).toBe(ID);
    expect(sheetIdFrom('ciao')).toBeNull();
    expect(sheetIdFrom('https://example.com/')).toBeNull();
  });

  it('crea il link e lo rilegge uguale, con il nome della scheda', () => {
    const link = buildCoachLink(SHEET_URL, ' Scheda dicembre & co ');
    expect(link).toMatch(/^https:\/\/palestra-kohl\.vercel\.app\/scheda\/\?id=/);
    expect(readCoachLink(link!)).toEqual({ sheetId: ID, tab: 'Scheda dicembre & co' });
    expect(readCoachLink(buildCoachLink(ID)!)).toEqual({ sheetId: ID });
    expect(buildCoachLink('non è un foglio')).toBeNull();
  });

  it("legge il link dell'app web e quello del componente per Sheets (spazi con %20)", () => {
    expect(readCoachLink(`https://palestra-kohl.vercel.app/app/?scheda=${ID}&tab=Giorno%20A`)).toEqual({ sheetId: ID, tab: 'Giorno A' });
    expect(readCoachLink(`https://palestra-kohl.vercel.app/scheda?id=${ID}`)).toEqual({ sheetId: ID });
    // ?id= fuori da /scheda/ non è un link della scheda
    expect(readCoachLink(`https://palestra-kohl.vercel.app/app/?id=${ID}`)).toBeNull();
    expect(readCoachLink('https://palestra-kohl.vercel.app/app/?salute=1')).toBeNull();
    expect(readCoachLink('https://palestra-kohl.vercel.app/scheda/?id=corto')).toBeNull();
  });

  it('trova il link dentro un messaggio copiato', () => {
    const text = `Ciao! Ecco la tua scheda su Ferro: ${buildCoachLink(ID, 'A')} a lunedì`;
    expect(findCoachLink(text)).toEqual({ sheetId: ID, tab: 'A' });
    expect(findCoachLink('niente link qui')).toBeNull();
    expect(findCoachLink(SHEET_URL)).toBeNull();
  });

  it("toglie dall'indirizzo solo i parametri della scheda", () => {
    expect(withoutCoachParams(`https://palestra-kohl.vercel.app/app/?scheda=${ID}&tab=A&x=1#top`)).toBe('/app/?x=1#top');
  });

  it('ricorda il link fino a 30 giorni', () => {
    const s = storage();
    savePendingCoachLink({ sheetId: ID, tab: 'A' }, s, 1000);
    expect(loadPendingCoachLink(s, 2000)).toEqual({ sheetId: ID, tab: 'A' });
    expect(loadPendingCoachLink(s, 1000 + 31 * 24 * 3600 * 1000)).toBeNull();
    expect(loadPendingCoachLink(s, 2000)).toBeNull();
    savePendingCoachLink({ sheetId: ID }, s, 1000);
    clearPendingCoachLink(s);
    expect(loadPendingCoachLink(s, 2000)).toBeNull();
  });
});
