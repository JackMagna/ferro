import { useState } from 'react';
import { errorLog, logText, reportsEnabled, setReportsEnabled } from '../../lib/errorReport';
import { t } from '../../lib/i18n';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';

/** Segnalazioni anonime degli errori: interruttore e copia degli ultimi errori di questo dispositivo. */
export function ErrorReportsPanel({ signedIn }: { signedIn: boolean }) {
  const [on, setOn] = useState(reportsEnabled);
  const [count] = useState(() => errorLog().length);
  const toast = useToast();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(logText(errorLog()));
      toast(t('Copiato: incollalo nel messaggio a chi ti aiuta.'));
    } catch {
      toast(t('Copia non riuscita.'), 'error');
    }
  };

  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-display text-lg font-semibold">{t('Segnalazioni di errore')}</h3>
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>
          {t('Invia gli errori in forma anonima')}
          <span className="block text-sm text-muted">
            {t('Se l’app si blocca, parte solo il testo tecnico dell’errore, la versione e il tipo di dispositivo: niente account, nome, email o dati di allenamento e di salute.')}
          </span>
        </span>
        <input
          type="checkbox"
          className="h-5 w-5 accent-plate"
          checked={on}
          onChange={(e) => {
            setReportsEnabled(e.target.checked);
            setOn(e.target.checked);
          }}
        />
      </label>
      {on && !signedIn && <p className="text-sm text-muted">{t('Senza account restano solo su questo dispositivo: partono quando accedi.')}</p>}
      {count > 0 ? (
        <Button onClick={() => void copy()}>{t('Copia gli ultimi errori ({n})', { n: count })}</Button>
      ) : (
        <p className="text-sm text-muted">{t('Nessun errore registrato su questo dispositivo.')}</p>
      )}
    </section>
  );
}
