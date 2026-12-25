import { useState } from 'react';
import { setUsageEnabled, usageEnabled } from '../../lib/usage';
import { sendUsage } from '../../services/usage';
import { t } from '../../lib/i18n';

/** Conteggio anonimo delle aperture: solo l'interruttore. */
export function UsagePanel() {
  const [on, setOn] = useState(usageEnabled);

  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-display text-lg font-semibold">{t('Statistiche anonime')}</h3>
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>
          {t('Conta le aperture in forma anonima')}
          <span className="block text-sm text-muted">
            {t('Al massimo una volta al giorno partono il tipo di dispositivo e se è la prima apertura della settimana, del mese o in assoluto: niente account, nome, dati di allenamento o di salute.')}
          </span>
        </span>
        <input
          type="checkbox"
          className="h-5 w-5 accent-plate"
          checked={on}
          onChange={(e) => {
            setUsageEnabled(e.target.checked);
            setOn(e.target.checked);
            void sendUsage();
          }}
        />
      </label>
    </section>
  );
}
