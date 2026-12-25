import { useEffect, useSyncExternalStore } from 'react';
import type { User } from 'firebase/auth';
import { isPlus, setPlus, subscribePlus } from '../lib/plus';
import { watchPlus } from '../services/plus';

/** Ferro Plus è acceso per chi sta usando l'app? */
export const usePlus = () => useSyncExternalStore(subscribePlus, isPlus, isPlus);

/** Da chiamare una volta in App: legge l'accesso a Plus dell'account e lo spegne quando si esce. */
export function usePlusAccess(user: User | null, authReady: boolean) {
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setPlus(false);
      return;
    }
    return watchPlus(uid);
  }, [uid, authReady]);
}
