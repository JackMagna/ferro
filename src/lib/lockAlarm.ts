/**
 * Fine del recupero anche a schermo bloccato, senza app nativa (iPhone e browser).
 *
 * A telefono bloccato la pagina si ferma: niente timer JavaScript e niente Web Audio. Un elemento <audio>
 * invece continua a suonare (nelle app sulla schermata Home di iPhone da iOS 15.4). Quindi, a ogni serie
 * completata, si prepara un file audio lungo quanto il recupero: silenzio, tre «tic» negli ultimi 3 secondi
 * e il segnale di fine. Il telefono lo riproduce fino in fondo anche se nel frattempo è stato bloccato.
 * Facoltativo (Aspetto → «Avviso a schermo bloccato»): l'audio di Ferro mette in pausa la musica di altre app.
 */

import { Capacitor } from '@capacitor/core';
import { currentPack, getFeedback } from './sound';
import { notesOf, type SoundPack } from './soundPacks';
import { t } from './i18n';

const RATE = 8000;

/** Attivo nelle impostazioni, con i suoni accesi, e non nell'app Android (lì c'è la notifica nativa). */
export function lockAlarmEnabled(): boolean {
  const f = getFeedback();
  return f.sound && f.lockAlarm && !Capacitor.isNativePlatform();
}

/** Campioni PCM 8 bit (128 = silenzio): `seconds` di attesa, poi il segnale. Serve anche ai test. */
export function alarmSamples(seconds: number, pack: SoundPack = 'classico'): Uint8Array {
  const wait = Math.max(0, seconds);
  const tail = 1.2;
  const out = new Uint8Array(Math.round((wait + tail) * RATE)).fill(128);
  const tone = (freq: number, start: number, duration: number, volume: number) => {
    if (start < 0) return;
    const from = Math.round(start * RATE);
    const n = Math.round(duration * RATE);
    for (let i = 0; i < n && from + i < out.length; i++) {
      const env = Math.exp((-4 * i) / n); // attacco netto, coda che si spegne
      out[from + i] = 128 + Math.round(127 * volume * env * Math.sin((2 * Math.PI * freq * i) / RATE));
    }
  };
  for (let s = 3; s >= 1; s--) if (wait - s >= 0) for (const n of notesOf(pack, 'tick')) tone(n.freq, wait - s + n.at, n.duration, 0.5);
  // più forte che nella pagina: qui il telefono è in tasca o sulla panca
  for (const n of notesOf(pack, 'restOver')) tone(n.freq, wait + n.at, n.duration, 0.9);
  return out;
}

/** File WAV (mono, 8 kHz, 8 bit): circa 8 kB al secondo, 1 MB per due minuti. */
export function wavBlob(samples: Uint8Array): Blob {
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  text(0, 'RIFF');
  v.setUint32(4, 36 + samples.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  text(36, 'data');
  v.setUint32(40, samples.length, true);
  return new Blob([header, samples as BlobPart], { type: 'audio/wav' });
}

let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let armedUntil = 0;

/** C'è un avviso in corso: la pagina non deve suonare di nuovo la fine del recupero. */
export const lockAlarmArmed = () => armedUntil > Date.now() - 5000;

/**
 * Prepara e avvia l'avviso per la fine del recupero (`endAt`, ms). Va chiamata dentro un tocco
 * (Completa serie, +30 s, −15 s), altrimenti Safari non lascia partire l'audio.
 */
export function armLockAlarm(endAt: number) {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  disarmLockAlarm();
  const seconds = (endAt - Date.now()) / 1000;
  if (seconds <= 0) return;
  url = URL.createObjectURL(wavBlob(alarmSamples(seconds, currentPack())));
  audio ??= new Audio();
  audio.src = url;
  armedUntil = endAt;
  try {
    // sulla schermata di blocco compare «Recupero · Ferro» con la barra di avanzamento
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: t('Recupero'), artist: 'Ferro' });
  } catch {
    /* Media Session non disponibile */
  }
  void audio.play().catch(() => { armedUntil = 0; });
}

export function disarmLockAlarm() {
  armedUntil = 0;
  if (audio) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (url) URL.revokeObjectURL(url);
  url = null;
}
