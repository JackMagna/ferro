import { useSyncExternalStore } from 'react';
import { getTheme, subscribeTheme } from '../lib/theme';

/** Il tema Caselle cambia anche la disposizione di Allenamento, non solo i colori. */
export const useCells = () => useSyncExternalStore(subscribeTheme, () => getTheme().theme === 'caselle');
