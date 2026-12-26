import { useEffect, useState } from 'react';
import { Heart } from '../ui/icons';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { connectHeartRate, isHeartRateSupported, type HeartRateConnection } from '../../services/heartRate';
import { watchInstalled } from '../../services/watch';
import { useHealthConsent } from '../privacy/HealthConsent';
import { t } from '../../lib/i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  bpm: number | null;
  connection: HeartRateConnection | null;
  /** battito dall'app di Ferro sull'orologio */
  onWatch: () => void;
  onConnected: (c: HeartRateConnection) => void;
  onBpm: (bpm: number) => void;
  onDisconnected: () => void;
}

export function HeartRateSheet({ open, onClose, bpm, connection, onWatch, onConnected, onBpm, onDisconnected }: Props) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const supported = isHeartRateSupported();
  const consent = useHealthConsent();
  const [watch, setWatch] = useState(false);
  useEffect(() => {
    if (open) void watchInstalled().then(setWatch);
  }, [open]);
  const useWatch = async () => {
    if (await consent.ensure()) onWatch();
  };

  const connect = async () => {
    // la frequenza viene salvata con l'allenamento: è un dato sulla salute
    if (!(await consent.ensure())) return;
    setError('');
    setBusy(true);
    try {
      onConnected(await connectHeartRate(onBpm, onDisconnected));
    } catch (err) {
      const name = (err as { name?: string }).name;
      setError(name === 'NotFoundError' ? t('Nessun sensore selezionato.') : err instanceof Error ? err.message : t('Connessione non riuscita.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={t('Frequenza cardiaca')}>
      <div className="space-y-4 text-[15px]">
        {connection ? (
          <div className="flex items-center gap-4 rounded-2xl bg-ink p-4">
            <Heart className="h-8 w-8 text-stop" />
            <div>
              <p className="num font-display text-4xl font-bold">{bpm ?? '–'} <span className="text-lg text-muted">bpm</span></p>
              <p className="text-sm text-muted">{connection.deviceName}</p>
            </div>
          </div>
        ) : (
          <p className="text-muted">
            {t("Collega una fascia cardio o un orologio che trasmette la frequenza via Bluetooth (per esempio Garmin con “Trasmetti frequenza cardiaca”, Polar, Coros). Media e massima vengono salvate con l'allenamento.")}
          </p>
        )}
        {!supported && (
          <p className="rounded-xl border border-line p-3 text-muted">
            {t("Questo browser non supporta il Bluetooth. Funziona con Chrome su Android e su computer; non su iPhone. L'Apple Watch non trasmette la frequenza in Bluetooth.")}
          </p>
        )}
        {watch && !connection && (
          <Button block variant="primary" onClick={() => void useWatch()}>{t("Usa il battito dell'orologio")}</Button>
        )}
        {connection?.watch && bpm === null && <p className="text-muted">{t("Apri Ferro sull'orologio e consenti la lettura del battito.")}</p>}
        {error && <p className="text-stop">{error}</p>}
        {connection ? (
          <Button block variant="danger" onClick={() => { connection.disconnect(); onDisconnected(); }}>{t('Scollega sensore')}</Button>
        ) : (
          <Button block variant={watch ? 'secondary' : 'primary'} disabled={!supported || busy} onClick={connect}>{busy ? t('Ricerca in corso…') : t('Cerca sensore')}</Button>
        )}
      </div>
    </Sheet>
  );
}
