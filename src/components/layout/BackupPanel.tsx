import { useRef } from 'react';
import { Download, Upload } from '../ui/icons';
import type { AutoBackupApi } from '../../hooks/useAutoBackup';
import { BEFORE_RESTORE } from '../../hooks/useAutoBackup';
import { EXPORT_EVERY, type ExportEvery } from '../../lib/backup';
import { isAndroidApp } from '../../services/healthConnect';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Segmented';
import { locale, t } from '../../lib/i18n';

/** «4 dic, 18:30» oppure «oggi, 18:30» */
export function backupWhen(ms: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const day = d.toDateString() === new Date().toDateString()
    ? t('oggi')
    : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  return `${day}, ${time}`;
}

const everyLabel = (e: ExportEvery) => (e === 7 ? t('Ogni settimana') : e === 30 ? t('Ogni mese') : t('Mai'));

interface Props {
  backup: AutoBackupApi;
  /** con l'account: «Esporta backup» classico (i dati sono già nel cloud) */
  onExport: () => void;
  onImport: (raw: unknown) => void;
}

export function BackupPanel({ backup, onExport, onImport }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const auto = backup.enabled;

  return (
    <section className="space-y-3 border-t border-line pt-5" data-testid="backup-panel">
      <h3 className="font-display text-lg font-semibold">{t('Backup')}</h3>
      {auto ? (
        <>
          <p className="text-sm text-muted">
            {t('Senza account Ferro salva da solo una copia al giorno su questo dispositivo (ultimi 7 giorni e 4 settimane). Se cambi telefono o cancelli l’app servono una copia salvata altrove o un account.')}
          </p>
          {backup.deviceCopy && (
            <p className="text-sm text-muted">{t('Nell’app Android la copia va anche nel backup di Google del telefono, se è attivo nelle impostazioni di Android: reinstallando Ferro te la propone.')}</p>
          )}
          <div className="space-y-1.5">
            <p className="text-sm font-semibold">{t('Ricordami di salvare una copia')}</p>
            <Segmented label={t('Ricordami di salvare una copia')} options={EXPORT_EVERY.map((e) => ({ value: e, label: everyLabel(e) }))} value={backup.prefs.every} onChange={backup.setEvery} />
            <p className="text-sm text-faint">
              {backup.prefs.lastExportAt
                ? t('Ultima copia salvata fuori dall’app: {quando}', { quando: backupWhen(backup.prefs.lastExportAt) })
                : t('Non hai ancora salvato una copia fuori dall’app.')}
            </p>
          </div>
          {backup.folderSupported && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold">{t('Cartella per le copie')}</p>
              {backup.folder ? (
                <>
                  <p className="text-sm text-muted">
                    {backup.folder.granted
                      ? t('Ferro aggiorna da solo il file ferro-backup.json nella cartella «{nome}».', { nome: backup.folder.name })
                      : t('Il browser chiede di nuovo il permesso per la cartella «{nome}».', { nome: backup.folder.name })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {!backup.folder.granted && <Button size="sm" variant="primary" onClick={() => void backup.regrantFolder()}>{t('Riattiva')}</Button>}
                    <Button size="sm" onClick={() => void backup.pickFolder()}>{t('Cambia cartella')}</Button>
                    <Button size="sm" variant="ghost" onClick={() => void backup.forgetFolder()}>{t('Smetti')}</Button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">{t('Scegli una cartella (anche di Google Drive, OneDrive o Dropbox sul computer): Ferro ci scrive la copia a ogni modifica.')}</p>
                  <Button size="sm" onClick={() => void backup.pickFolder()}>{t('Scegli cartella')}</Button>
                </>
              )}
            </div>
          )}
        </>
      ) : (
        <p className="text-sm text-muted">{t('Un file con scheda, allenamenti e misure. Puoi reimportarlo su un altro dispositivo.')}</p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button icon={<Download className="h-4 w-4" />} onClick={() => (auto ? void backup.saveCopy() : onExport())}>{auto ? t('Salva una copia') : t('Esporta backup')}</Button>
        <Button icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>{t('Importa backup')}</Button>
        <input
          ref={fileRef}
          type="file"
          // nell'app Android il selettore di file non riconosce sempre i .json: lì si mostrano tutti i file
          accept={isAndroidApp() ? undefined : 'application/json,.json'}
          className="hidden"
          data-testid="backup-file"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              onImport(JSON.parse(await file.text()));
            } catch {
              onImport(null);
            }
          }}
        />
      </div>

      {auto && backup.snapshots.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold">{t('Copie su questo dispositivo')}</p>
          <ul className="divide-y divide-line rounded-xl border border-line" data-testid="backup-snapshots">
            {backup.snapshots.map((s) => (
              <li key={s.day} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{s.day === BEFORE_RESTORE ? t('Prima dell’ultimo ripristino') : backupWhen(s.savedAt)}</p>
                  <p className="text-xs text-muted">
                    {t('{n} allenamenti · {m} misure · {p} pasti', { n: s.summary.sessions, m: s.summary.measurements, p: s.summary.meals })}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => void backup.restore(s.day)}>{t('Ripristina')}</Button>
              </li>
            ))}
          </ul>
          {backup.persisted === false && (
            <p className="text-xs text-faint">{t('Questo browser può cancellare i dati dei siti quando manca spazio: installa Ferro sulla schermata Home o salva una copia fuori dall’app.')}</p>
          )}
        </div>
      )}
    </section>
  );
}
