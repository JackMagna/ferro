import { normalize, type LibraryExercise, type LibraryMuscle } from './exerciseLibrary';
import type { ExerciseGuide } from './exerciseGuides';
import { suggestLibraryId } from './exerciseMatch';
import { t } from './i18n';

interface Option { id?: string; name: string; libraryId?: string; hint?: string }

/** Aggiunge agli esercizi della scheda e già fatti quelli con la guida di Ferro (nomi italiani, altrimenti quelli della libreria). */
export function withGuides<T extends Option>(options: T[], guides: ExerciseGuide[], library: LibraryExercise[], skip: Option[], italian: boolean): (T | Option)[] {
  const byId = new Map(library.map((e) => [e.id, e]));
  const seen = new Set([...skip, ...options].map((o) => normalize(o.name)));
  // stesso esercizio con un altro nome («Chest press» e «Chest press (distensioni alla macchina)»)
  const ids = new Set([...skip, ...options].map((o) => o.libraryId));
  const extra = guides.flatMap((g): Option[] => {
    const libraryId = g.libraryIds[0];
    const name = italian ? g.name : byId.get(libraryId)?.name;
    if (!name || g.libraryIds.some((id) => ids.has(id)) || seen.has(normalize(name))) return [];
    seen.add(normalize(name));
    return [{ name, libraryId, hint: t('Con guida') }];
  });
  return [...options, ...extra];
}

/** Solo gli esercizi che hanno uno di questi muscoli come principale; chi non si riconosce nella libreria resta fuori. */
export function sameMuscle<T extends Option>(options: T[], muscles: LibraryMuscle[], library: LibraryExercise[]): T[] {
  const byId = new Map(library.map((e) => [e.id, e]));
  return options.filter((o) => {
    const ex = byId.get(o.libraryId ?? suggestLibraryId(o.name, library) ?? '');
    return !!ex && muscles.some((m) => ex.primaryMuscles.includes(m));
  });
}
