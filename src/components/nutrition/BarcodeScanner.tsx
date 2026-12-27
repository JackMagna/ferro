import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { createBarcodeReader } from '../../services/barcodeDetector';
import { t } from '../../lib/i18n';

interface Props { onCode: (code: string) => void; onClose: () => void }

/** Fotocamera e lettore di codici a barre. Si ferma da sola alla prima lettura o alla chiusura. */
export function BarcodeScanner({ onCode, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const stop = () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
    (async () => {
      const loading = createBarcodeReader();
      loading.catch(() => undefined);
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false });
        if (stopped) { stop(); return; }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
      } catch {
        if (!stopped) setError(t('Non riesco ad aprire la fotocamera. Controlla il permesso del browser oppure scrivi il codice a mano.'));
        stop();
        return;
      }
      let reader: Awaited<typeof loading>;
      try {
        reader = await loading;
      } catch {
        if (!stopped) setError(t('Non riesco a caricare il lettore di codici a barre. Controlla la connessione oppure scrivi il codice a mano.'));
        stop();
        return;
      }
      if (stopped) return;
      setReady(true);
      // un fotogramma alla volta: il successivo parte solo quando il precedente è stato letto
      const scan = async () => {
        const video = videoRef.current;
        try {
          const found = video && video.readyState >= 2 ? await reader.detect(video) : [];
          const code = found[0]?.rawValue;
          if (stopped) return;
          if (code) { stop(); onCode(code); return; }
        } catch {
          /* un fotogramma non leggibile: si riprova al prossimo */
        }
        if (!stopped) timer = window.setTimeout(() => void scan(), 250);
      };
      void scan();
    })();
    return stop;
    // onCode cambia a ogni rendering del genitore: la lettura deve partire una volta sola
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-2 rounded-2xl border border-line p-3">
      {error ? <p role="alert" className="text-sm text-stop">{error}</p> : (
        <video ref={videoRef} muted playsInline aria-label={t('Anteprima della fotocamera')} className="aspect-video w-full rounded-xl bg-ink object-cover" />
      )}
      <p className="text-sm text-muted">{ready || error ? t('Inquadra il codice a barre del prodotto.') : t('Preparo la fotocamera…')}</p>
      <Button onClick={onClose}>{t('Chiudi la fotocamera')}</Button>
    </div>
  );
}
