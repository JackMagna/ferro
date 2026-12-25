import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { setPlus } from '../lib/plus';

/** Segue `plus/{uid}`: Ferro Plus è acceso se il documento ha `active: true`. Restituisce la funzione per smettere. */
export function watchPlus(uid: string): () => void {
  return onSnapshot(
    doc(db, 'plus', uid),
    (snap) => {
      // senza rete e senza copia in cache Firestore dice «non esiste»: si tiene l'ultima risposta vera
      if (snap.metadata.fromCache && !snap.exists()) return;
      setPlus(snap.data()?.active === true);
    },
    (err) => {
      if (err.code === 'permission-denied') setPlus(false);
    }
  );
}
