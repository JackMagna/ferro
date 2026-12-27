import { useState } from 'react';
import { MEAL_LINK_PROMPT, findMealLink, type MealLink } from '../../lib/mealLink';
import { todayISO } from '../../lib/ids';
import { t } from '../../lib/i18n';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Copy } from '../ui/icons';

interface Props { open: boolean; onClose: () => void; onLink: (link: MealLink) => void }

/** Come far preparare i pasti a Claude o a un altro assistente, e dove incollare il link se non si apre da solo. */
export function AssistantSheet({ open, ...rest }: Props) {
  return (
    <Sheet open={open} onClose={rest.onClose} title={t('Pasti da Claude o altri assistenti')}>
      <Assistant {...rest} />
    </Sheet>
  );
}

function Assistant({ onClose, onLink }: Omit<Props, 'open'>) {
  const [copied, setCopied] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MEAL_LINK_PROMPT);
      setError('');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(t('Non riesco a copiare: apri «Leggi le istruzioni», seleziona il testo e copialo a mano.'));
    }
  };
  const read = () => {
    const link = findMealLink(text, todayISO());
    if (!link) {
      setError(t('Non trovo un link del pasto nel testo. Incolla la risposta intera o il link che inizia con {base}', { base: 'ferroworkout.com/pasto/' }));
      return;
    }
    onClose();
    onLink(link);
  };

  return (
    <div className="space-y-5">
      <p className="text-[15px] text-muted">{t('Racconti o fotografi il pasto all’assistente che usi già, lui prepara un link e Ferro lo apre con i valori da confermare.')}</p>
      <section className="space-y-3">
        <ol className="list-decimal space-y-1 pl-5 text-[15px]">
          <li>{t('Copia le istruzioni e incollale all’assistente. In Claude puoi metterle in un progetto: così valgono per tutte le chat.')}</li>
          <li>{t('Scrivi cosa hai mangiato, per esempio «a pranzo 80 g di pasta al pomodoro e una mela», oppure manda una foto.')}</li>
          <li>{t('Tocca il link «Apri in Ferro», controlla i valori e conferma.')}</li>
        </ol>
        <Button variant="primary" block icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>{copied ? t('Copiate') : t('Copia le istruzioni')}</Button>
        <details className="text-sm text-muted">
          <summary className="min-h-11 cursor-pointer py-2.5">{t('Leggi le istruzioni')}</summary>
          <textarea aria-label={t('Istruzioni per l’assistente')} readOnly rows={10} className="field font-mono text-xs" value={MEAL_LINK_PROMPT} onFocus={(e) => e.currentTarget.select()} />
        </details>
      </section>
      <section className="space-y-2">
        <label className="label" htmlFor="al-text">{t('Se il link non apre Ferro, incollalo qui')}</label>
        <textarea id="al-text" rows={3} className="field text-sm" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} />
        {error && <p role="alert" className="text-sm text-stop">{error}</p>}
        <Button block disabled={!text.trim()} onClick={read}>{t('Leggi il pasto')}</Button>
      </section>
      <p className="text-xs text-faint">{t('Ferro non è collegato all’assistente e non gli manda niente. Quello che gli scrivi o gli mostri lo riceve il suo servizio, con le sue condizioni.')}</p>
    </div>
  );
}
