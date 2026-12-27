import { useState } from 'react';
import type { FoodEntry, MealType } from '../../types';
import { MEAL_LABEL, MEAL_TYPES, NUTRIENTS, addDays, scaleNutrients, type NutrientValues } from '../../lib/nutrition';
import { alreadyLogged, type LinkedFood, type MealLink } from '../../lib/mealLink';
import { parseNumber } from '../../lib/measuresSheet';
import { newId, todayISO } from '../../lib/ids';
import { locale, t } from '../../lib/i18n';
import { Sheet } from '../ui/Sheet';
import { Button, IconButton } from '../ui/Button';
import { Trash2 } from '../ui/icons';

interface Props {
  link: MealLink | null;
  meals: FoodEntry[];
  onClose: () => void;
  onConfirm: (entries: FoodEntry[], date: string) => void;
}

/** Pasto arrivato con un link di un assistente: si controlla, si corregge e si conferma. Senza conferma non si salva niente. */
export function MealLinkSheet({ link, ...rest }: Props) {
  return (
    <Sheet open={!!link} onClose={rest.onClose} title={t('Pasto da confermare')}>
      {/* un link nuovo riparte da zero, anche se il pannello è già aperto */}
      {link && <Confirm key={JSON.stringify(link)} link={link} {...rest} />}
    </Sheet>
  );
}

interface Row { id: number; food: LinkedFood; grams: string; kcal: string; /** valori da cui si ricalcola se cambiano i grammi */ base: NutrientValues; baseGrams?: number }

const txt = (n: number | undefined) => (n === undefined ? '' : String(n).replace('.', ','));
const kcalOf = (v: string) => (/^0+$/.test(v.trim()) ? 0 : parseNumber(v));
const fmt = (n: number) => n.toLocaleString(locale, { maximumFractionDigits: 1 });
const nutrients = (f: LinkedFood): NutrientValues => Object.fromEntries(NUTRIENTS.filter((n) => f[n] !== undefined).map((n) => [n, f[n]]));

function Confirm({ link, meals, onClose, onConfirm }: Omit<Props, 'link'> & { link: MealLink }) {
  const today = todayISO();
  const [mealType, setMealType] = useState<MealType>(link.mealType);
  const [date, setDate] = useState(link.date ?? today);
  const [rows, setRows] = useState<Row[]>(() => link.foods.map((food, id) => ({ id, food, grams: txt(food.grams), kcal: txt(food.kcal), base: nutrients(food), baseGrams: food.grams })));

  const change = (id: number, patch: (r: Row) => Row) => setRows((list) => list.map((r) => (r.id === id ? patch(r) : r)));
  const changeGrams = (id: number, text: string) => change(id, (r) => {
    const grams = parseNumber(text);
    if (!grams) return { ...r, grams: text, food: { ...r.food, grams: undefined } };
    // il link non diceva i grammi: quelli scritti ora sono la quantità dei valori già presenti
    if (!r.baseGrams) return { ...r, grams: text, food: { ...r.food, grams } };
    const scaled = scaleNutrients(r.base, r.baseGrams, grams);
    return { ...r, grams: text, food: { ...r.food, ...scaled, grams }, kcal: txt(scaled.kcal) };
  });
  const changeKcal = (id: number, text: string) => change(id, (r) => {
    const food = { ...r.food, kcal: kcalOf(text), kcalEstimated: undefined };
    return { ...r, kcal: text, food, base: nutrients(food), baseGrams: r.baseGrams && (food.grams ?? r.baseGrams) };
  });

  const ready = rows.length > 0 && rows.every((r) => r.food.kcal !== undefined && (r.grams.trim() === '' || r.food.grams !== undefined));
  const total = rows.reduce((sum, r) => sum + (r.food.kcal ?? 0), 0);
  const repeated = alreadyLogged(rows.map((r) => ({ name: r.food.name, kcal: Math.round(r.food.kcal ?? -1) })), meals, date, mealType);

  const confirm = () => {
    if (!ready) return;
    onConfirm(rows.map(({ food }) => ({ ...food, kcal: Math.round(food.kcal!), id: newId('meal'), date, mealType, source: 'link' as const })), date);
  };

  return (
    <div className="space-y-4">
      <p className="text-[15px] text-muted">{t('Questi valori li ha preparati un assistente e possono essere sbagliati: controllali prima di aggiungerli.')}</p>
      {repeated && <p role="status" className="rounded-xl border border-plate/50 bg-plate/5 p-3 text-[15px]">{t('Questo pasto è già nel diario: se lo aggiungi di nuovo conterà due volte.')}</p>}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="ml-type">{t('Pasto')}</label>
          <select id="ml-type" className="field" value={mealType} onChange={(e) => setMealType(e.target.value as MealType)}>
            {MEAL_TYPES.map((mt) => <option key={mt} value={mt}>{MEAL_LABEL[mt]}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="ml-date">{t('Giorno')}</label>
          <input id="ml-date" type="date" className="field" value={date} max={addDays(today, 1)} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </div>
      </div>

      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} aria-label={r.food.name} className="space-y-2 rounded-2xl border border-line p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="break-words font-semibold">{r.food.name}</p>
                <p className="text-sm text-muted">{t('P {p} · C {c} · G {f}', { p: r.food.proteinG === undefined ? '–' : fmt(r.food.proteinG), c: r.food.carbsG === undefined ? '–' : fmt(r.food.carbsG), f: r.food.fatG === undefined ? '–' : fmt(r.food.fatG) })}</p>
              </div>
              <IconButton label={t('Togli {name}', { name: r.food.name })} onClick={() => setRows((list) => list.filter((x) => x.id !== r.id))}><Trash2 className="h-4 w-4" /></IconButton>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor={`ml-g-${r.id}`}>{t('Quantità (g)')}</label>
                <input id={`ml-g-${r.id}`} className="field" inputMode="decimal" value={r.grams} placeholder={t('Facoltativa')} onChange={(e) => changeGrams(r.id, e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor={`ml-k-${r.id}`}>{t('Calorie (kcal)')}{r.food.kcalEstimated ? ' ≈' : ''}</label>
                <input id={`ml-k-${r.id}`} className="field" inputMode="decimal" value={r.kcal} onChange={(e) => changeKcal(r.id, e.target.value)} />
              </div>
            </div>
            {r.food.kcal === undefined && <p className="text-sm text-plate">{t('Mancano le calorie: scrivile per poter aggiungere il pasto.')}</p>}
          </li>
        ))}
      </ul>

      <p className="flex items-baseline justify-between"><span className="text-muted">{t('Totale')}</span><span className="tabular-nums text-lg font-semibold">{fmt(Math.round(total))} kcal</span></p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button onClick={onClose}>{t('Non aggiungere')}</Button>
        <Button variant="primary" disabled={!ready} onClick={confirm}>{repeated ? t('Aggiungi comunque') : t('Aggiungi al diario')}</Button>
      </div>
    </div>
  );
}
