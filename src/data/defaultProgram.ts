import type { ProgramExercise, WorkoutProgram } from '../types';
import { t } from '../lib/i18n';

const PROGRESSIONE: Record<number, string> = {
  1: '3X10', 2: '4X10', 3: '3X8 ' + t('AUMENTO PESO'), 4: '4X8', 5: '3X6 ' + t('AUMENTO PESO'), 6: '4X6'
};
const CEDIMENTO: Record<number, string> = {
  1: '10-9-8..', 2: '10-9-8..', 3: '10-9-8..', 4: '10-9-8..', 5: '10-9-8..', 6: '10-9-8..'
};
const CORE: Record<number, string> = {
  1: '4xMAX', 2: '4xMAX', 3: '4xMAX', 4: '4xMAX', 5: '4xMAX', 6: '4xMAX'
};

function ex(
  id: string,
  name: string,
  libraryId: string,
  sectionType: ProgramExercise['sectionType'],
  note: string,
  warmupNote: string
): ProgramExercise {
  const weeks = sectionType === 'progressione' ? PROGRESSIONE : sectionType === 'cedimento' ? CEDIMENTO : CORE;
  return {
    id,
    name,
    libraryId,
    sectionType,
    note,
    warmupNote,
    restTimeSec: sectionType === 'core' ? 90 : 120,
    weeks: { ...weeks }
  };
}

/** Scheda di partenza per chi non ha ancora una scheda: si può modificare dall'app o sostituire con quella del coach. */
export const DEFAULT_PROGRAM: WorkoutProgram = {
  title: t('Scheda di esempio'),
  athlete: '',
  trainer: '',
  totalWeeks: 6,
  days: [
    {
      id: 'giorno-1',
      title: t('Giorno {n}', { n: 1 }),
      subtitle: t('Petto, dorso, spalle e addome'),
      exercises: [
        ex('ex-1-1', t('Chest press presa sopra'), 'Leverage_Chest_Press', 'progressione', t('Presa orizzontale prona, petto alto'), t('2 serie di avvicinamento')),
        ex('ex-1-2', t('Rematore al pulley triangolo'), 'Seated_Cable_Rows', 'progressione', t('Adduzione scapolare'), t('2 serie di avvicinamento')),
        ex('ex-1-3', t('Croci ai cavi alti'), 'Cable_Crossover', 'cedimento', t('Cedimento tecnico, gomiti bloccati'), t('1 serie di avvicinamento')),
        ex('ex-1-4', t('Trazioni al pull down machine'), 'Wide-Grip_Lat_Pulldown', 'cedimento', t('Focus dorsali'), t('1 serie di avvicinamento')),
        ex('ex-1-5', t('Lento manubri panca 70°'), 'Seated_Dumbbell_Press', 'progressione', t('Panca inclinata a 70°, niente compensi'), t('1 serie di avvicinamento')),
        ex('ex-1-6', t('Alzate laterali prono panca 60°'), 'Lying_Rear_Delt_Raise', 'cedimento', t('Petto aderente alla panca a 60°'), t('1 serie di avvicinamento')),
        ex('ex-1-7', t('Reverse crunch declinata'), 'Decline_Reverse_Crunch', 'core', t('Arrotola il bacino verso il torace'), '')
      ]
    },
    {
      id: 'giorno-2',
      title: t('Giorno {n}', { n: 2 }),
      subtitle: t('Gambe, braccia e catena posteriore'),
      exercises: [
        ex('ex-2-1', t('Pressa 45°'), 'Leg_Press', 'progressione', t('Pressione costante sui talloni, lombari sempre appoggiate'), t('2 serie di avvicinamento')),
        ex('ex-2-2', t('Leg curl seduto'), 'Seated_Leg_Curl', 'progressione', t('Cosce bloccate, perno al ginocchio'), t('2 serie di avvicinamento')),
        ex('ex-2-3', t('Curl bilanciere'), 'Barbell_Curl', 'progressione', t('Gomiti fermi ai fianchi, niente oscillazioni'), t('2 serie di avvicinamento')),
        ex('ex-2-4', t('Push down sbarra'), 'Triceps_Pushdown', 'progressione', t('Estensione completa dei gomiti'), t('2 serie di avvicinamento')),
        ex('ex-2-5', t('Curl manubri panca 45°'), 'Incline_Dumbbell_Curl', 'cedimento', t('Massimo allungamento del bicipite in partenza'), t('1 serie di avvicinamento')),
        ex('ex-2-6', t('French press manubri panca piana'), 'Lying_Dumbbell_Tricep_Extension', 'cedimento', t('Gomiti inclinati indietro di 10-15°'), t('1 serie di avvicinamento')),
        ex('ex-2-7', t('Hyperextension'), 'Hyperextensions_Back_Extensions', 'core', t('Contrai lombari e glutei senza iperestendere'), '')
      ]
    }
  ],
  guidelines: {
    modalitaEsecuzione: [
      t('Fare 3 allenamenti a settimana alternando i due giorni'),
      t('Movimenti controllati con discesa lenta di 2-3 secondi')
    ],
    progressione: t('Usa un carico e aumentalo ogni due settimane abbassando le ripetizioni'),
    cedimento: t('Porta tutte le serie a cedimento tecnico; se superi le ripetizioni, aumenta il carico')
  }
};

export const SECTION_LABELS: Record<ProgramExercise['sectionType'], string> = {
  progressione: 'Progressione',
  cedimento: 'Cedimento',
  core: 'Core'
};
