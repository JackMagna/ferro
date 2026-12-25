import { useEffect, useState } from 'react';
import { t } from '../../lib/i18n';
import { setUsageEnabled } from '../../lib/usage';
import { usageNoticeDue, usageNoticeSeen } from '../../services/usage';
import { Button } from '../ui/Button';

/** Una volta sola, a chi usava Ferro prima dei conteggi: lo si avvisa e può dire di no prima che partano (dal giorno dopo). */
export function UsageNotice() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    void usageNoticeDue().then(setOpen);
  }, []);
  // vale come visto dopo qualche secondo sullo schermo, non se la guida lo copre
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible' || document.body.classList.contains('driver-active')) return;
      usageNoticeSeen();
      clearInterval(timer);
    }, 5000);
    return () => { clearInterval(timer); };
  }, [open]);
  if (!open) return null;
  const close = () => { usageNoticeSeen(); setOpen(false); };

  return (
    <div role="status" className="mb-5 rounded-2xl border border-line bg-raised p-4 text-[15px]">
      <p className="font-semibold">{t('Da domani Ferro conta le aperture')}</p>
      <p className="mt-1 text-sm text-muted">
        {t('In forma anonima e una volta al giorno, per sapere quante persone lo usano: niente account, nome, dati di allenamento o di salute. Puoi cambiare idea in Account e dati.')}{' '}
        <a className="underline" href="https://ferroworkout.com/privacypolicy.html" target="_blank" rel="noreferrer">{t('Informativa sulla privacy')}</a>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={close}>{t('Va bene')}</Button>
        <Button onClick={() => { setUsageEnabled(false); close(); }}>{t('Non contarmi')}</Button>
      </div>
    </div>
  );
}
