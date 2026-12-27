import { useState } from 'react';
import type { FoodEntry } from '../../types';
import { mealOf, type Proposal } from '../../lib/assistant';
import { MEAL_LABEL } from '../../lib/nutrition';
import { formatDistance, formatDuration } from '../../lib/activity';
import { formatDate, formatKg, formatLoad, todayISO } from '../../lib/ids';
import { t } from '../../lib/i18n';
import { MealLinkSheet } from '../nutrition/MealLinkSheet';
import { Button } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { ClipboardList } from '../ui/icons';

interface Props {
  proposals: Proposal[];
  meals: FoodEntry[];
  /** la scheda attuale segue il foglio del coach */
  coachProgram: boolean;
  /** è collegato un foglio dove vanno anche le misure */
  sheetConnected: boolean;
  /** salva la proposta (non un pasto, che ha il suo pannello); false se la persona si è fermata, per esempio al consenso */
  onAccept: (p: Exclude<Proposal, { kind: 'meal' }>) => Promise<boolean>;
  onAcceptMeal: (id: string, entries: FoodEntry[], date: string) => Promise<boolean>;
  onDiscard: (id: string) => void;
}

/** Quello che gli assistenti collegati hanno preparato: avviso in alto e pannello dove si guarda, si conferma o si scarta. */
export function ProposalInbox({ proposals, meals, coachProgram, sheetConnected, onAccept, onAcceptMeal, onDiscard }: Props) {
  const [open, setOpen] = useState(false);
  const [mealId, setMealId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const n = proposals.length;
  const authors = new Set(proposals.map((p) => p.by));
  const meal = proposals.find((p) => p.id === mealId && p.kind === 'meal');

  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };
  const accept = (p: Proposal) => {
    if (p.kind === 'meal') {
      setOpen(false);
      setMealId(p.id);
    } else {
      void run(() => onAccept(p)).then((done) => { if (done && n <= 1) setOpen(false); });
    }
  };

  return (
    <>
      {n > 0 && (
        <div role="status" className="mb-5 flex items-center gap-3 rounded-2xl border border-plate/50 bg-plate/10 p-3">
          <ClipboardList className="h-6 w-6 shrink-0 text-plate" />
          <p className="min-w-0 flex-1 text-[15px]">
            <span className="block font-semibold">{authors.size > 1 ? t('{n} cose preparate dai tuoi assistenti', { n }) : n === 1 ? t('{nome} ha preparato una cosa', { nome: proposals[0].by }) : t('{nome} ha preparato {n} cose', { nome: proposals[0].by, n })}</span>
            <span className="block text-sm text-muted">{t('Controlla prima di salvare')}</span>
          </p>
          <Button size="sm" variant="primary" onClick={() => setOpen(true)}>{t('Vedi')}</Button>
        </div>
      )}
      <Sheet open={open && n > 0} onClose={() => setOpen(false)} title={t('Da confermare')}>
        <div className="space-y-4">
          <p className="text-[15px] text-muted">{t('Queste cose le ha preparate un assistente e possono contenere errori. Si salva solo quello che confermi.')}</p>
          <ul className="space-y-3">
            {proposals.map((p) => (
              <li key={p.id} aria-label={titleOf(p)} className="space-y-3 rounded-2xl border border-line p-3 text-[15px]">
                <div>
                  <p className="break-words font-semibold">{titleOf(p)}</p>
                  {authors.size > 1 && <p className="break-words text-sm text-muted">{t('Preparato da {nome}', { nome: p.by })}</p>}
                  {p.kind !== 'program' && <p className="text-sm text-muted">{formatDate(p.data.date ?? todayISO(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>}
                </div>
                <Details p={p} />
                {p.kind === 'program' && (
                  <p className="rounded-xl bg-ink p-3 text-sm text-muted">
                    {coachProgram
                      ? t('Prende il posto della scheda del tuo coach, che resta da parte: la riprendi quando vuoi da Scheda. Nel frattempo Ferro non segue il suo foglio e non ci scrive i carichi.')
                      : t('Prende il posto della scheda attuale, che resta da parte: la riprendi quando vuoi da Scheda.')}
                  </p>
                )}
                {p.kind === 'measurement' && sheetConnected && <p className="text-sm text-muted">{t('Come le altre misure, può essere scritta anche nel foglio del coach.')}</p>}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button disabled={busy} onClick={() => onDiscard(p.id)}>{t('Scarta')}</Button>
                  <Button variant="primary" disabled={busy} onClick={() => accept(p)}>{p.kind === 'meal' ? t('Controlla') : p.kind === 'program' ? t('Usa questa scheda') : t('Aggiungi')}</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
      <MealLinkSheet
        link={meal?.kind === 'meal' ? mealOf(meal.data, todayISO()) : null}
        meals={meals}
        onClose={() => { setMealId(null); setOpen(true); }}
        onConfirm={(entries, date) => void run(() => onAcceptMeal(meal!.id, entries, date)).then((done) => { if (done) setMealId(null); })}
      />
    </>
  );
}

function titleOf(p: Proposal): string {
  switch (p.kind) {
    case 'meal': return MEAL_LABEL[p.data.mealType];
    case 'water': return t('Acqua');
    case 'measurement': return t('Peso e misure');
    case 'workout': return p.data.title || t('Allenamento');
    case 'program': return t('Scheda: {titolo}', { titolo: p.data.title || t('Senza nome') });
  }
}

const cm = (n: number | undefined) => n !== undefined && `${formatKg(n)} cm`;

function Details({ p }: { p: Proposal }) {
  if (p.kind === 'water') return <p>{p.data.ml} ml</p>;
  if (p.kind === 'meal') {
    const known = p.data.foods.every((f) => f.kcal !== undefined);
    return (
      <p className="break-words">
        {p.data.foods.map((f) => (f.grams ? `${f.name} (${formatKg(f.grams)} g)` : f.name)).join(', ')}
        {known && <span className="block text-sm text-muted">{Math.round(p.data.foods.reduce((n, f) => n + f.kcal!, 0))} kcal</span>}
      </p>
    );
  }
  if (p.kind === 'measurement') {
    const m = p.data;
    const rows: [string, string | false][] = [
      [t('Peso'), m.weightKg !== undefined && `${formatKg(m.weightKg)} kg`], [t('Grasso'), m.bodyFat !== undefined && `${formatKg(m.bodyFat)}%`],
      [t('Petto'), cm(m.chestCm)], [t('Vita'), cm(m.waistCm)], [t('Addome'), cm(m.abdomenCm)], [t('Fianchi'), cm(m.hipsCm)], [t('Braccio'), cm(m.armsCm)], [t('Coscia'), cm(m.thighsCm)]
    ];
    return <ul>{rows.filter(([, v]) => v).map(([k, v]) => <li key={k} className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className="tabular-nums">{v}</span></li>)}</ul>;
  }
  if (p.kind === 'workout') {
    return (
      <ul className="space-y-1.5">
        {p.data.exercises.map((e, i) => (
          <li key={i}>
            <span className="break-words">{e.name}</span>
            <span className="block text-sm tabular-nums text-muted">
              {e.sets.map((s) => [s.reps > 0 && `${formatLoad(s.weightKg)} × ${s.reps}`, s.durationSec && formatDuration(s.durationSec), s.distanceM && formatDistance(s.distanceM)].filter(Boolean).join(' ')).join(' · ')}
            </span>
            {e.note && <span className="block break-words text-sm text-muted">{e.note}</span>}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">{[p.data.totalWeeks === 1 ? t('1 settimana') : t('{n} settimane', { n: p.data.totalWeeks }), p.data.days.length === 1 ? t('1 giorno') : t('{n} giorni', { n: p.data.days.length })].join(' · ')}</p>
      {p.data.guidelines && <p className="break-words text-sm">{p.data.guidelines}</p>}
      {p.data.days.map((d, i) => (
        <details key={i} open={i === 0} className="rounded-xl bg-ink px-3">
          <summary className="min-h-11 cursor-pointer break-words py-2.5 font-semibold">{d.title || t('Giorno {n}', { n: i + 1 })}</summary>
          <ul className="space-y-1.5 pb-3">
            {d.exercises.map((e, j) => {
              const weeks = Object.values(e.weeks);
              const same = weeks.every((w) => w === weeks[0]);
              return (
                <li key={j}>
                  <span className="break-words">{e.name}</span>
                  <span className="block text-sm text-muted">{same ? weeks[0] : weeks.map((w, k) => t('S{n}: {testo}', { n: k + 1, testo: w })).join(' · ')}</span>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </div>
  );
}
