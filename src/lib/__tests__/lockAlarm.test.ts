import { describe, expect, it } from 'vitest';
import { alarmSamples, wavBlob } from '../lockAlarm';

const RATE = 8000;
const loud = (s: Uint8Array, from: number, to: number) => s.slice(Math.round(from * RATE), Math.round(to * RATE)).some((v) => Math.abs(v - 128) > 20);

describe('avviso a schermo bloccato', () => {
  it('silenzio per tutto il recupero, tic negli ultimi 3 secondi, segnale alla fine', () => {
    const s = alarmSamples(90);
    expect(s.length).toBe(Math.round(91.2 * RATE));
    expect(loud(s, 0, 86.9)).toBe(false);
    expect(loud(s, 87, 87.1)).toBe(true); // tic a −3 s
    expect(loud(s, 89.5, 89.95)).toBe(false);
    expect(loud(s, 90, 90.2)).toBe(true); // segnale di fine
  });

  it('recupero più corto di 3 secondi: niente tic prima dello zero', () => {
    const s = alarmSamples(1.5);
    expect(loud(s, 0, 0.45)).toBe(false);
    expect(loud(s, 0.5, 0.6)).toBe(true); // il tic a −1 s
    expect(s.length).toBe(Math.round(2.7 * RATE));
  });

  it('WAV valido: intestazione RIFF di 44 byte, mono 8 kHz 8 bit', async () => {
    const samples = alarmSamples(2);
    const blob = wavBlob(samples);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + samples.length);
    const v = new DataView(await blob.arrayBuffer());
    expect(String.fromCharCode(...new Uint8Array(v.buffer, 0, 4))).toBe('RIFF');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(RATE);
    expect(v.getUint16(34, true)).toBe(8);
  });
});
