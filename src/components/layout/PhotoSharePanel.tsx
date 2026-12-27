import type { PhotoShareApi } from '../../hooks/usePhotoShare';
import { Button } from '../ui/Button';
import { t } from '../../lib/i18n';

/** Account e dati: chi vede le foto dei progressi, revoca ed eliminazione. Si mostra solo a chi le ha usate. */
export function PhotoSharePanel({ api }: { api: PhotoShareApi }) {
  const { photos, busy } = api;
  if (!photos.consent && !photos.folderId) return null;
  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-display text-lg font-semibold">{t('Foto per il coach')}</h3>
      <p className="text-sm text-muted">
        {photos.permissionId && photos.coachEmail
          ? t('Le può aprire {email}. Sono nel tuo Google Drive.', { email: photos.coachEmail })
          : t('Al momento nessun coach può aprirle.')}
      </p>
      <div className="flex flex-wrap gap-2">
        {photos.permissionId && (
          <Button disabled={busy} onClick={() => window.confirm(t('Togliere al coach l’accesso a tutte le foto? Restano nel tuo Google Drive.')) && void api.revokeAccess()}>{t('Togli l’accesso al coach')}</Button>
        )}
        <Button variant="danger" disabled={busy} onClick={() => window.confirm(t('Eliminare dal tuo Google Drive tutte le foto mandate al coach e revocare il consenso? Non si può annullare.')) && void api.removeAll()}>{t('Elimina tutte le foto')}</Button>
      </div>
    </section>
  );
}
