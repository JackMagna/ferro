/** Raccolte di suoni di Ferro: solo note, nessun file. Le usano la pagina (lib/sound.ts) e l'avviso a schermo bloccato (lib/lockAlarm.ts). */
export type SoundPack = 'classico' | 'campana' | 'legno' | 'arcade';
export type Cue = 'tick' | 'setDone' | 'restOver';

export interface Note {
  freq: number;
  /** secondi dall'inizio del segnale */
  at: number;
  duration: number;
  volume: number;
  type?: OscillatorType;
}

export const SOUND_PACKS: { id: SoundPack; label: string }[] = [
  { id: 'classico', label: 'Classici' },
  { id: 'campana', label: 'Campana' },
  { id: 'legno', label: 'Legno' },
  { id: 'arcade', label: 'Arcade' }
];

const NOTES: Record<SoundPack, Record<Cue, Note[]>> = {
  classico: {
    tick: [{ freq: 880, at: 0, duration: 0.1, volume: 0.12 }],
    setDone: [{ freq: 660, at: 0, duration: 0.15, volume: 0.18 }],
    restOver: [
      { freq: 1046, at: 0, duration: 0.2, volume: 0.3, type: 'triangle' },
      { freq: 1318, at: 0.18, duration: 0.3, volume: 0.3, type: 'triangle' },
      { freq: 1568, at: 0.36, duration: 0.45, volume: 0.3, type: 'triangle' }
    ]
  },
  // due colpi lunghi, come la campana del ring
  campana: {
    tick: [{ freq: 1175, at: 0, duration: 0.12, volume: 0.1 }],
    setDone: [{ freq: 784, at: 0, duration: 0.5, volume: 0.2 }],
    restOver: [
      { freq: 784, at: 0, duration: 0.45, volume: 0.35 },
      { freq: 784, at: 0.4, duration: 0.8, volume: 0.35 }
    ]
  },
  // colpi secchi e bassi, per chi non vuole farsi notare
  legno: {
    tick: [{ freq: 520, at: 0, duration: 0.04, volume: 0.25, type: 'triangle' }],
    setDone: [{ freq: 420, at: 0, duration: 0.06, volume: 0.35, type: 'triangle' }],
    restOver: [
      { freq: 520, at: 0, duration: 0.07, volume: 0.5, type: 'triangle' },
      { freq: 520, at: 0.15, duration: 0.07, volume: 0.5, type: 'triangle' },
      { freq: 700, at: 0.3, duration: 0.1, volume: 0.5, type: 'triangle' }
    ]
  },
  arcade: {
    tick: [{ freq: 1200, at: 0, duration: 0.05, volume: 0.06, type: 'square' }],
    setDone: [
      { freq: 988, at: 0, duration: 0.07, volume: 0.08, type: 'square' },
      { freq: 1319, at: 0.07, duration: 0.18, volume: 0.08, type: 'square' }
    ],
    restOver: [
      { freq: 523, at: 0, duration: 0.1, volume: 0.12, type: 'square' },
      { freq: 659, at: 0.1, duration: 0.1, volume: 0.12, type: 'square' },
      { freq: 784, at: 0.2, duration: 0.1, volume: 0.12, type: 'square' },
      { freq: 1046, at: 0.3, duration: 0.35, volume: 0.12, type: 'square' }
    ]
  }
};

/** Note di un segnale; una raccolta sconosciuta (salvata da una versione più nuova) vale come la classica. */
export const notesOf = (pack: SoundPack, cue: Cue): Note[] => (NOTES[pack] ?? NOTES.classico)[cue];
