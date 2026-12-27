import { describe, expect, it } from 'vitest';
import { EMPTY_PHOTOS, dataUrlToBlob, hasPhotoConsent, isEmail, normalizePhotos, photoFileName, photoSize, weightForWeek } from '../photos';

describe('foto per il coach', () => {
  it('normalizza i dati salvati e scarta le voci senza file', () => {
    expect(normalizePhotos(undefined)).toEqual(EMPTY_PHOTOS);
    const p = normalizePhotos({
      consent: { version: 1, at: '2027-01-04T08:00:00Z' }, coachEmail: 'coach@example.com', folderId: 'c', permissionId: 3,
      entries: [{ id: 'a', date: '2027-01-04', week: 2, files: { front: 'x', altro: 'y' }, spreadsheetId: 's' }, { id: 'b', date: '2027-01-05', files: {} }, null]
    });
    expect(p.entries).toEqual([{ id: 'a', date: '2027-01-04', week: 2, files: { front: 'x' }, note: undefined, spreadsheetId: 's' }]);
    expect(p.permissionId).toBeUndefined();
    expect(hasPhotoConsent(p)).toBe(true);
    expect(hasPhotoConsent({ ...p, consent: { version: 0, at: 'x' } })).toBe(false);
  });

  it('rimpicciolisce sul lato lungo dopo il taglio e non ingrandisce mai', () => {
    expect(photoSize(3000, 4000, 0)).toEqual({ sy: 0, sh: 4000, width: 1200, height: 1600 });
    expect(photoSize(3000, 4000, 0.25)).toEqual({ sy: 1000, sh: 3000, width: 1600, height: 1600 });
    expect(photoSize(600, 800, 0)).toMatchObject({ width: 600, height: 800 });
    expect(photoSize(100, 100, 5).sh).toBe(50);
  });

  it('peso: ultimo della stessa settimana, vuoto se manca', () => {
    const m = [{ id: '1', date: '2027-01-06', week: 1, weightKg: 82.4 }, { id: '2', date: '2027-01-04', week: 1, weightKg: 83 }, { id: '3', date: '2027-01-12', week: 2 }];
    expect(weightForWeek(m, 1)).toBe('82,4');
    expect(weightForWeek(m, 2)).toBe('');
  });

  it('nome del file ed email', () => {
    expect(photoFileName('2027-01-04', 1, 'side')).toBe('2027-01-04 settimana 1 lato.jpg');
    expect(isEmail(' coach@example.com ')).toBe(true);
    expect(isEmail('coach@example')).toBe(false);
  });

  it('immagine del canvas in un file JPEG, errore se il canvas è vuoto', async () => {
    const b = dataUrlToBlob(`data:image/jpeg;base64,${btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0))}`);
    expect(b.type).toBe('image/jpeg');
    expect([...new Uint8Array(await b.arrayBuffer())]).toEqual([0xff, 0xd8, 0xff, 0]);
    expect(() => dataUrlToBlob('data:,')).toThrow();
  });
});
