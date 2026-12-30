import { useState } from 'react';
import type { FoodEntry, MealType, SavedMeal } from '../../types';
import { MEAL_LABEL, MEAL_TYPES, NUTRIENTS, eatenAtFrom, entriesFromSaved, scaleNutrients, timeOfDay, totalsOf, withGrams, type Nutrient, type NutrientValues } from '../../lib/nutrition';
import { Bookmark } from '../ui/icons';
import { parseNumber } from '../../lib/measuresSheet';
import { newId } from '../../lib/ids';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { entryFromProduct, type OffProduct, type ProductIssue } from '../../lib/offMap';
import { ProductLookup } from './ProductLookup';
import { ISSUE_TEXT } from './productIssue';
import { t } from '../../lib/i18n';

export interface MealDraft {
  mealType: MealType;
  name?: string;
  kcal?: number;
  planMealId?: string;
  source?: FoodEntry['source'];
  barcode?: string;
  nutriScore?: FoodEntry['nutriScore'];
  nova?: FoodEntry['nova'];
}

interface Props {
  open: boolean;
  onClose: () => void;
  date: string;
  /** se presente si modifica un pasto già salvato */
  editing: FoodEntry | null;
  defaults: MealDraft;
  recent: FoodEntry[];
  savedMeals: SavedMeal[];
  onSave: (e: FoodEntry) => void;
  /** aggiunge tutti i cibi di un pasto salvato */
  onAddMany: (entries: FoodEntry[]) => void;
  onDelete: (id: string) => void;
}

const txt = (n: number | undefined) => (n === undefined ? '' : String(n).replace('.', ','));
/** Come parseNumber, ma accetta lo zero (petto di pollo: 0 g di carboidrati). */
const amount = (v: string) => (/^0+([.,]0*)?$/.test(v.trim()) ? 0 : parseNumber(v));
/** Valore da salvare: lo zero resta vuoto, come prima. */
const stored = (v: string) => amount(v) || undefined;

/** Modulo per aggiungere o modificare un cibo/pasto. */
export function MealSheet({ open, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={rest.onClose} title={rest.editing ? t('Modifica pasto') : t('Aggiungi cibo')}>
      <MealForm {...rest} />
    </Sheet>
  );
}

type Texts = Record<Nutrient, string>;
const textsOf = (v: NutrientValues) => Object.fromEntries(NUTRIENTS.map((n) => [n, txt(v[n])])) as Texts;
const valuesOf = (texts: Texts): NutrientValues => Object.fromEntries(NUTRIENTS.map((n) => [n, amount(texts[n])]).filter(([, v]) => v !== undefined));

/** Valori di partenza da cui si ricalcola quando cambiano i grammi. */
interface Base { grams: number; values: NutrientValues }

function MealForm({ date, editing: saved, defaults, recent, savedMeals, onSave, onAddMany, onDelete, onClose }: Omit<Props, 'open'>) {
  const [editing] = useState(() => (saved ? withGrams(saved) : null));
  const [mealType, setMealType] = useState<MealType>(editing?.mealType ?? defaults.mealType);
  const [name, setName] = useState(editing?.name ?? defaults.name ?? '');
  const [values, setValues] = useState<Texts>(() => textsOf(editing ?? { kcal: defaults.kcal }));
  const [grams, setGrams] = useState(txt(editing?.grams));
  const [base, setBase] = useState<Base | null>(() => (editing?.grams ? { grams: editing.grams, values: valuesOf(textsOf(editing)) } : null));
  const [estimated, setEstimated] = useState(!!editing?.kcalEstimated);
  const [issue, setIssue] = useState<ProductIssue | 'senza-kcal' | null>(null);
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [macros, setMacros] = useState(!!(editing?.proteinG || editing?.carbsG || editing?.fatG));
  const [time, setTime] = useState(editing?.eatenAt ? timeOfDay(editing.eatenAt) : '');
  const [details, setDetails] = useState(!!(editing?.fiberG || editing?.sugarG || editing?.saltG));
  const [product, setProduct] = useState<Pick<FoodEntry, 'barcode' | 'nutriScore' | 'nova' | 'source'>>({});
  const { kcal, proteinG: protein, carbsG: carbs, fatG: fat, fiberG: fiber, sugarG: sugar, saltG: salt } = values;

  /** Riempie il modulo con un cibo già pronto (prodotto cercato o cibo usato prima), senza perdere nessun valore. */
  const fill = (e: Partial<FoodEntry> & { name: string }) => {
    const texts = textsOf(e);
    setName(e.name);
    setValues(texts);
    setGrams(txt(e.grams));
    setBase(e.grams ? { grams: e.grams, values: valuesOf(texts) } : null);
    setEstimated(!!e.kcalEstimated);
    setMacros(e.proteinG !== undefined || e.carbsG !== undefined || e.fatG !== undefined);
    setDetails(e.fiberG !== undefined || e.sugarG !== undefined || e.saltG !== undefined);
    setProduct({ barcode: e.barcode, nutriScore: e.nutriScore, nova: e.nova, source: e.source === 'piano' ? 'manuale' : e.source });
  };
  const applyProduct = (p: OffProduct, g: number) => {
    const e = entryFromProduct(p, g);
    fill(e);
    // si ricalcola dai valori per 100 g, che sono i più precisi
    setBase({ grams: 100, values: { kcal: p.kcal100, proteinG: p.protein100, carbsG: p.carbs100, fatG: p.fat100, fiberG: p.fiber100, sugarG: p.sugar100, saltG: p.salt100 } });
    setIssue(e.kcal === undefined ? 'senza-kcal' : p.issue ?? null);
  };

  /** Valore corretto a mano: da qui in poi i grammi si ricalcolano partendo da questo. */
  const setValue = (n: Nutrient, text: string) => {
    const next = { ...values, [n]: text };
    setValues(next);
    if (n === 'kcal') { setEstimated(false); setIssue(null); }
    const g = amount(grams);
    if (g) setBase({ grams: g, values: valuesOf(next) });
  };
  const changeGrams = (text: string) => {
    setGrams(text);
    const g = amount(text);
    if (g && base) setValues((old) => ({ ...old, ...textsOf(scaleNutrients(base.values, base.grams, g)) }));
  };
  /** Grammi scritti dopo i valori: si riferiscono a quelli già nel modulo. */
  const keepBase = () => {
    const g = amount(grams);
    if (g && !base) setBase({ grams: g, values: valuesOf(values) });
  };

  const kcalN = amount(kcal);
  const bad = [protein, carbs, fat, fiber, sugar, salt, grams].some((v) => v.trim() !== '' && amount(v) === undefined);
  const valid = name.trim() !== '' && kcalN !== undefined && !bad;

  const save = () => {
    if (!valid) return;
    const day = editing?.date ?? date;
    onSave({
      ...editing,
      id: editing?.id ?? newId('meal'),
      date: day,
      mealType,
      name: name.trim(),
      kcal: Math.round(kcalN!),
      grams: stored(grams),
      kcalEstimated: estimated || undefined,
      proteinG: stored(protein),
      carbsG: stored(carbs),
      fatG: stored(fat),
      fiberG: stored(fiber),
      sugarG: stored(sugar),
      saltG: stored(salt),
      notes: notes.trim() || undefined,
      planMealId: editing?.planMealId ?? defaults.planMealId,
      eatenAt: time ? eatenAtFrom(day, time) : undefined,
      source: product.source ?? editing?.source ?? defaults.source ?? 'manuale',
      barcode: product.barcode ?? editing?.barcode ?? defaults.barcode,
      nutriScore: product.nutriScore ?? editing?.nutriScore ?? defaults.nutriScore,
      nova: product.nova ?? editing?.nova ?? defaults.nova,
      // ogni salvataggio da inviare di nuovo a Health Connect; l'invio lo decide useHealthSync
      healthSynced: editing?.healthSynced === undefined ? undefined : false
    });
    onClose();
  };

  return (
    <div className="space-y-4">
      {!editing && savedMeals.length > 0 && (
        <div>
          <p className="label">{t('Pasti salvati')}</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {savedMeals.map((s) => (
              <button
                key={s.id} type="button"
                onClick={() => { onAddMany(entriesFromSaved(s, date, mealType, () => newId('meal'))); onClose(); }}
                className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-plate/60 px-3 text-sm hover:border-plate"
              >
                <Bookmark className="h-3.5 w-3.5 text-plate" />
                {s.name} · {totalsOf(s.items).kcal}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-faint">{t('Un tocco aggiunge tutti i cibi del pasto a “{meal}”.', { meal: MEAL_LABEL[mealType] })}</p>
        </div>
      )}

      {!editing && <ProductLookup onPick={applyProduct} />}

      {!editing && recent.length > 0 && (
        <div>
          <p className="label">{t('Usati più spesso')}</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {recent.map((r) => (
              <button
                key={r.id} type="button"
                onClick={() => { fill(r); setIssue(null); }}
                className="min-h-10 shrink-0 rounded-full border border-line px-3 text-sm hover:border-faint"
              >
                {r.name}{r.grams ? ` ${txt(r.grams)} g` : ''} · {r.kcalEstimated ? '≈ ' : ''}{r.kcal}
              </button>
            ))}
          </div>
        </div>
      )}

      <div>
        <label className="label" htmlFor="f-type">{t('Pasto')}</label>
        <select id="f-type" className="field" value={mealType} onChange={(e) => setMealType(e.target.value as MealType)}>
          {MEAL_TYPES.map((mt) => <option key={mt} value={mt}>{MEAL_LABEL[mt]}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="f-name">{t('Cosa hai mangiato')}</label>
        <input id="f-name" className="field" value={name} onChange={(e) => { setName(e.target.value); if (!e.target.value.trim()) setProduct({}); }} placeholder={t('Es. Pasta al pomodoro 80 g')} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="f-grams">{t('Quantità (g)')}</label>
          <input id="f-grams" className="field" inputMode="decimal" value={grams} onChange={(e) => changeGrams(e.target.value)} onBlur={keepBase} placeholder={t('Facoltativa')} />
        </div>
        <div>
          <label className="label" htmlFor="f-kcal">{t('Calorie (kcal)')}{estimated ? ' ≈' : ''}</label>
          <input id="f-kcal" className="field" inputMode="decimal" value={kcal} onChange={(e) => setValue('kcal', e.target.value)} placeholder={t('Es. 350')} />
        </div>
        {issue ? (
          <p role="status" className="col-span-2 text-sm text-plate">{ISSUE_TEXT[issue]}</p>
        ) : (
          base && <p className="col-span-2 text-xs text-faint">{t('Se cambi i grammi, calorie e macro si ricalcolano.')}</p>
        )}
      </div>

      {macros ? (
        <div className="grid grid-cols-3 gap-3">
          {([['p', t('Proteine (g)'), protein, 'proteinG'], ['c', t('Carboidrati (g)'), carbs, 'carbsG'], ['f', t('Grassi (g)'), fat, 'fatG']] as const).map(([id, label, value, key]) => (
            <div key={id}>
              <label className="label" htmlFor={`f-${id}`}>{label}</label>
              <input id={`f-${id}`} className="field" inputMode="decimal" value={value} onChange={(e) => setValue(key, e.target.value)} />
            </div>
          ))}
        </div>
      ) : (
        <button type="button" className="text-[15px] font-medium text-plate hover:underline" onClick={() => setMacros(true)}>{t('Aggiungi proteine, carboidrati, grassi')}</button>
      )}
      {bad && <p role="alert" className="text-sm text-stop">{t('Scrivi solo numeri in quantità e valori nutrizionali.')}</p>}

      <div>
        <label className="label" htmlFor="f-time">{t('Ora (facoltativa)')}</label>
        <input id="f-time" type="time" className="field" value={time} onChange={(e) => setTime(e.target.value)} />
        <p className="mt-1 text-xs text-faint">{t('Se la lasci vuota uso un orario tipico per questo pasto.')}</p>
      </div>

      {details ? (
        <div className="grid grid-cols-3 gap-3">
          {([['fib', t('Fibre (g)'), fiber, 'fiberG'], ['sug', t('Zuccheri (g)'), sugar, 'sugarG'], ['salt', t('Sale (g)'), salt, 'saltG']] as const).map(([id, label, value, key]) => (
            <div key={id}>
              <label className="label" htmlFor={`f-${id}`}>{label}</label>
              <input id={`f-${id}`} className="field" inputMode="decimal" value={value} onChange={(e) => setValue(key, e.target.value)} />
            </div>
          ))}
        </div>
      ) : (
        <button type="button" className="text-[15px] font-medium text-plate hover:underline" onClick={() => setDetails(true)}>{t('Aggiungi fibre, zuccheri, sale')}</button>
      )}

      <div>
        <label className="label" htmlFor="f-notes">{t('Note')}</label>
        <input id="f-notes" className="field" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        {editing && <Button variant="danger" className="mr-auto" onClick={() => { onDelete(editing.id); onClose(); }}>{t('Elimina')}</Button>}
        <Button onClick={onClose}>{t('Annulla')}</Button>
        <Button variant="primary" disabled={!valid} onClick={save}>{t('Salva')}</Button>
      </div>
    </div>
  );
}
