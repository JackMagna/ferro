import { useState } from 'react';
import { Compass, LogIn, LogOut, Smartphone } from '../ui/icons';
import type { User } from 'firebase/auth';
import type { AppData } from '../../hooks/useAppData';
import { useInstallPrompt } from '../../hooks/usePWA';
import { appRelease } from '../../services/errorReports';
import { isAndroidApp } from '../../services/healthConnect';
import { downloadText } from '../../lib/download';
import { todayISO } from '../../lib/ids';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { HealthPanel } from './HealthPanel';
import { AppearancePanel } from './AppearancePanel';
import { PlusPanel } from './PlusPanel';
import { AppleHealthPanel } from './AppleHealthPanel';
import type { HealthApi } from '../../hooks/useHealthSync';
import { useHealthConsent } from '../privacy/HealthConsent';
import { consentDate } from '../../lib/consent';
import { CREATOR_NAME, LICENSES_URL, NEWS_URL, PRIVACY_URL } from '../../lib/links';
import { t } from '../../lib/i18n';
import { PhotoSharePanel } from './PhotoSharePanel';
import type { PhotoShareApi } from '../../hooks/usePhotoShare';
import { AssistantsPanel } from '../assistant/AssistantsPanel';
import { GymCardPanel } from './GymCardPanel';
import { ErrorReportsPanel } from './ErrorReportsPanel';
import { UsagePanel } from './UsagePanel';
import { DeleteAccount, SignInMethods } from './SignInMethods';
import { EmailAuth } from '../onboarding/EmailAuth';
import { BackupPanel } from './BackupPanel';
import type { AutoBackupApi } from '../../hooks/useAutoBackup';

interface Props {
  open: boolean;
  onClose: () => void;
  user: User | null;
  data: AppData;
  onLogin: () => void;
  /** accesso o registrazione con email riusciti */
  onEmailDone: (user: User, created: boolean, verificationSent?: boolean) => void;
  onLogout: () => void;
  /** elimina l'account e tutti i dati (la conferma la chiede chi lo implementa); password per chi entra solo con email */
  onDeleteAccount: (password?: string) => void;
  onImport: (raw: unknown) => void;
  /** backup automatico senza account */
  backup: AutoBackupApi;
  health: HealthApi;
  photoShare: PhotoShareApi;
  onRevokeAssistant: (id: string) => void;
  /** elimina misure, pasti e dieta; con true non chiede conferma (già chiesta) */
  onDeleteHealthData: (confirmed?: boolean) => void;
  /** riapre la guida al primo accesso */
  onTour: () => void;
}

export function AccountSheet({ open, onClose, user, data, onLogin, onEmailDone, onLogout, onDeleteAccount, onImport, backup, health, photoShare, onRevokeAssistant, onDeleteHealthData, onTour }: Props) {
  const consent = useHealthConsent();
  const revoke = () => {
    if (!window.confirm(t('Revocare il consenso ai dati sulla salute? Ferro scollega Google Health e Health Connect e non salva più misure, pasti e dieta.'))) return;
    consent.revoke();
    health.disconnect();
    health.setSource('none');
    if (window.confirm(t('Vuoi eliminare anche i dati sanitari già salvati (misure, pasti e dieta)?\n\nOK: sì, eliminali · Annulla: no, tienili'))) onDeleteHealthData(true);
  };
  const { canInstall, installed, isIOS, install } = useInstallPrompt();
  const [withEmail, setWithEmail] = useState(false);

  const exportBackup = () => {
    // consenso, foto per il coach e collegamento con gli assistenti non vanno nel backup: si danno nell'app, non si importano da un file
    const { ready: _ready, consent: _consent, photos: _photos, assistants: _assistants, proposals: _proposals, previousProgram: _previous, ...rest } = data;
    void downloadText(`irontrack-backup-${todayISO()}.json`, JSON.stringify({ app: 'irontrack', version: 2, ...rest }, null, 2), 'application/json');
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('Account e dati')}>
      <div className="space-y-6 text-[15px]">
        <section className="space-y-3">
          {user ? (
            <>
              <p>
                {t('Connesso come')} <strong>{user.displayName || user.email}</strong>
                {user.email && user.displayName && <span className="block text-sm text-muted">{user.email}</span>}
              </p>
              <p className="text-sm text-muted">{t('I dati sono salvati nel cloud e sincronizzati tra i tuoi dispositivi.')}</p>
              <Button icon={<LogOut className="h-4 w-4" />} onClick={onLogout}>{t('Esci')}</Button>
              <SignInMethods user={user} />
              <DeleteAccount user={user} onDelete={onDeleteAccount} />
            </>
          ) : (
            <>
              <p className="text-muted">{t("Stai usando l'app senza account: i dati sono solo su questo dispositivo.")}</p>
              <Button variant="primary" icon={<LogIn className="h-4 w-4" />} onClick={onLogin}>{t('Accedi con Google')}</Button>
              {withEmail ? (
                <EmailAuth onDone={(u, created, sent) => { setWithEmail(false); onEmailDone(u, created, sent); }} onCancel={() => setWithEmail(false)} />
              ) : (
                <Button onClick={() => setWithEmail(true)}>{t('Usa email e password')}</Button>
              )}
            </>
          )}
        </section>

        <section className="space-y-3 border-t border-line pt-5">
          <h3 className="font-display text-lg font-semibold">{t('Guida')}</h3>
          <p className="text-sm text-muted">{t('Un minuto per vedere tutto quello che fa Ferro, sezione per sezione.')}</p>
          <Button icon={<Compass className="h-4 w-4" />} onClick={onTour}>{t('Rivedi la guida')}</Button>
        </section>

        <AppearancePanel />

        <PlusPanel />

        <GymCardPanel />

        <HealthPanel health={health} />

        <AppleHealthPanel measurements={data.measurements} meals={data.meals} />

        {consent.valid && consent.consent && (
          <section className="space-y-3 border-t border-line pt-5">
            <h3 className="font-display text-lg font-semibold">{t('Consenso sui dati sanitari')}</h3>
            <p className="text-sm text-muted">{t('Dato il {d}. Serve per salvare misure, pasti, dieta e dati di Google Health, Health Connect e Apple Salute.', { d: consentDate(consent.consent) })}</p>
            <Button variant="danger" onClick={revoke}>{t('Revoca il consenso')}</Button>
          </section>
        )}

        <PhotoSharePanel api={photoShare} />

        {user && <AssistantsPanel grants={data.assistants} onRevoke={onRevokeAssistant} />}

        <BackupPanel backup={backup} onExport={exportBackup} onImport={onImport} />

        <ErrorReportsPanel signedIn={!!user} />

        <UsagePanel />

        <div className="space-y-2 border-t border-line pt-4 text-sm text-faint">
          <p>{t("Versione dell'app:")} {appRelease()}</p>
          <p>{t('Ferro è sviluppata da {nome}, programmatore.', { nome: CREATOR_NAME })}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <a href={PRIVACY_URL} target="_blank" rel="noopener" className="underline">{t('Informativa sulla privacy')}</a>
            <a href={LICENSES_URL} target="_blank" rel="noopener" className="underline">{t('Licenze e crediti')}</a>
            <a href={NEWS_URL} target="_blank" rel="noopener" className="underline">{t('Novità')}</a>
          </p>
        </div>

        {!installed && !isAndroidApp() && (
          <section className="space-y-3 border-t border-line pt-5">
            <h3 className="font-display text-lg font-semibold">{t("Installa l'app")}</h3>
            {canInstall ? (
              <Button icon={<Smartphone className="h-4 w-4" />} onClick={install}>{t('Installa sul dispositivo')}</Button>
            ) : isIOS ? (
              <p className="text-muted">{t('Su iPhone: in Safari tocca Condividi, poi “Aggiungi alla schermata Home”.')}</p>
            ) : (
              <p className="text-muted">{t('Dal menu del browser scegli “Installa app” o “Aggiungi a schermata Home”.')}</p>
            )}
          </section>
        )}
      </div>
    </Sheet>
  );
}
