import type { ReactNode } from 'react';
import type { AutoBackupApi } from '../../hooks/useAutoBackup';
import { backupWhen } from './BackupPanel';
import { Button } from '../ui/Button';
import { X } from '../ui/icons';
import { t } from '../../lib/i18n';

/**
 * Senza account: propone di ripristinare l'ultima copia se i dati sono spariti,
 * oppure ricorda di salvare una copia fuori dal telefono quando è il momento.
 */
export function BackupBanner({ backup }: { backup: AutoBackupApi }) {
  if (!backup.enabled) return null;
  const { offer } = backup;

  if (offer) {
    return (
      <Banner
        title={t('Ritrova i tuoi dati')}
        text={t('Su questo dispositivo c’è una copia di Ferro ({quando}) con {n} allenamenti.', { quando: backupWhen(offer.savedAt), n: offer.summary.sessions })}
        action={<Button size="sm" variant="primary" onClick={() => void backup.restore(offer.key)}>{t('Ripristina')}</Button>}
        onClose={backup.dismissOffer}
        closeLabel={t('No, grazie')}
      />
    );
  }

  if (!backup.due) return null;
  return (
    <Banner
      title={t('Salva una copia dei tuoi dati')}
      text={t('Senza account i dati sono solo su questo telefono. Mettine una copia su iCloud Drive, Google Drive o dove preferisci: se cambi telefono la ritrovi.')}
      action={<Button size="sm" variant="primary" onClick={() => void backup.saveCopy()}>{t('Salva')}</Button>}
      onClose={backup.snooze}
      closeLabel={t('Più tardi')}
    />
  );
}

function Banner({ title, text, action, onClose, closeLabel }: { title: string; text: string; action: ReactNode; onClose: () => void; closeLabel: string }) {
  return (
    <div role="status" data-testid="backup-banner" className="mb-5 flex items-center gap-3 rounded-2xl border border-plate/50 bg-plate/10 p-3">
      <div className="min-w-0 flex-1 text-[15px]">
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-muted">{text}</p>
      </div>
      {action}
      <button type="button" aria-label={closeLabel} title={closeLabel} className="-mr-1 rounded-lg p-1.5 text-muted hover:text-chalk" onClick={onClose}>
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
