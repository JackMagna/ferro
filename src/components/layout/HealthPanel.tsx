import { Switch } from '../ui/Switch';
import { useState } from 'react';
import { ExternalLink, Scale } from '../ui/icons';
import { ConsentCheckbox, useHealthConsent } from '../privacy/HealthConsent';
import type { HealthApi } from '../../hooks/useHealthSync';
import { isAndroidApp, openHealthConnectSettings } from '../../services/healthConnect';
import type { HealthSource } from '../../services/health';
import { Button } from '../ui/Button';
import { t } from '../../lib/i18n';

/** Testo tradotto con le parti tra ** in grassetto. */
const bold = (s: string) => s.split('**').map((p, i) => (i % 2 ? <strong key={i}>{p}</strong> : p));

function HealthConnectDisclosure() {
  return (
    <div className="space-y-2 rounded-xl border border-line bg-ink p-3 text-sm">
      <p className="font-semibold text-chalk">{t('Cosa fa Ferro con Health Connect')}</p>
      <ul className="space-y-1 pl-5 [list-style:disc]">
        <li>{bold(t("**legge** peso, massa grassa, frequenza cardiaca e calorie bruciate con l'attività; solo quando tocchi «Importa dall'orologio», gli allenamenti delle ultime 2 settimane registrati da altre app, con la distanza;"))}</li>
        <li>{bold(t("**scrive** peso e massa grassa che inserisci in Ferro, gli allenamenti (tipo, durata, serie, volume e distanza) e, solo se lo attivi, le calorie dei pasti e l'acqua bevuta."))}</li>
      </ul>
      <p>{t('Solo per mostrarti i tuoi progressi. Niente pubblicità, niente cessione a terzi. I permessi si gestiscono da Health Connect.')}</p>
    </div>
  );
}

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Cosa Ferro può fare davvero in Health Connect, e l'ultimo errore: per capire subito se qualcosa si blocca. */
function HealthConnectStatusBox({ health }: { health: HealthApi }) {
  const s = health.hcStatus;
  const items: [string, boolean | undefined][] = s
    ? [
        [t('Allenamenti'), s.workouts],
        [t('Peso'), s.write.includes('weight')],
        [t('Frequenza cardiaca'), s.read.includes('heartRate')]
      ]
    : [];
  return (
    <div className="space-y-2 rounded-xl border border-line p-3 text-sm" role="status">
      <p className="font-semibold">{t('Permessi concessi a Ferro')}</p>
      {s ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {items.map(([label, ok]) => (
            <li key={label} className={ok === false ? 'text-stop' : 'text-muted'}>
              {ok === undefined ? '?' : ok ? '✓' : '✗'} {label}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{t('Health Connect non risponde: controlla che sia installato e aggiornato.')}</p>
      )}
      {s?.workouts === false && (
        <div className="space-y-2">
          <p>{t('Manca il permesso per gli allenamenti: Ferro non può salvarli in Health Connect.')}</p>
          <Button size="sm" variant="primary" disabled={health.busy} onClick={() => void health.connect()}>{t('Concedi i permessi')}</Button>
        </div>
      )}
      <p className="text-muted">
        {health.lastSentAt ? t('Ultimo invio riuscito: {quando}', { quando: when(health.lastSentAt) }) : t('Nessun invio riuscito finora.')}
      </p>
      {health.lastError && (
        <p className="text-stop">
          {t('Ultimo errore: {err}', { err: health.lastError })}
          {health.lastErrorAt ? ` (${when(health.lastErrorAt)})` : ''}
        </p>
      )}
    </div>
  );
}

const OPTIONS: { id: HealthSource; label: string; hint: string }[] = [
  { id: 'none', label: t('Nessuna'), hint: t('Non collegare niente') },
  { id: 'healthconnect', label: 'Health Connect', hint: t("Solo nell'app Android") }
];

/** Fonte dei dati salute: Health Connect, nell'app Android. */
export function HealthPanel({ health }: { health: HealthApi }) {
  const android = isAndroidApp();
  const consent = useHealthConsent();
  const [checked, setChecked] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  // Consenso e disclosure in un solo passaggio: la casella salva il consenso, poi si collega.
  const connect = () => {
    if (!consent.valid) {
      if (!checked) return;
      consent.grant();
    }
    void health.connect();
  };
  const importBody = async () => {
    if (await consent.ensure()) void health.importBody();
  };
  const canConnect = consent.valid || checked;

  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-display text-lg font-semibold">{t('Dati salute')}</h3>
      <p className="text-sm text-muted">{t("Scegli da dove importare peso, massa grassa e frequenza cardiaca. Le pesate che inserisci nell'app vengono inviate alla stessa fonte.")}</p>

      <div role="radiogroup" aria-label={t('Fonte dati salute')} className="grid gap-2">
        {OPTIONS.map((o) => {
          const disabled = o.id === 'healthconnect' && !android;
          const active = health.source === o.id;
          return (
            <button
              key={o.id} type="button" role="radio" aria-checked={active} disabled={disabled}
              onClick={() => health.setSource(o.id)}
              className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left disabled:opacity-45 ${active ? 'border-plate bg-plate/10' : 'border-line'}`}
            >
              <span className="font-semibold">{o.label}</span>
              <span className="text-sm text-muted">{disabled ? t("Serve l'app Android") : o.hint}</span>
            </button>
          );
        })}
      </div>

      {health.source === 'healthconnect' && !health.connected && (
        <div className="space-y-3 text-sm text-muted">
          <HealthConnectDisclosure />
          {!consent.valid && <ConsentCheckbox checked={checked} onChange={setChecked} label={t("Ho letto e acconsento al trattamento dei miei dati sulla salute come descritto nell'")} />}
          <Button variant="primary" disabled={health.busy || !canConnect} onClick={connect}>{t('Collega Health Connect')}</Button>
        </div>
      )}

      {health.source !== 'none' && health.connected && (
        <div className="space-y-3">
          <label className="flex items-start gap-3 rounded-xl bg-ink p-3">
            <Switch className="mt-0.5" checked={health.autoLog} onChange={(e) => health.setAutoLog(e.target.checked)} />
            <span>
              <span className="block font-semibold">{t('Salva gli allenamenti in Health Connect')}</span>
              <span className="block text-sm text-muted">
                {t('Con il loro tipo (forza, corsa, bici, nuoto, pilates…), durata, serie, volume e distanza. Health Connect ti chiede il permesso.')}
              </span>
            </span>
          </label>
          <label className="flex items-start gap-3 rounded-xl bg-ink p-3">
            <Switch className="mt-0.5" checked={health.autoHr} onChange={(e) => health.setAutoHr(e.target.checked)} />
            <span>
              <span className="block font-semibold">{t('Importa il battito dopo ogni allenamento')}</span>
              <span className="block text-sm text-muted">{t("Media e massimo, letti da soli quando apri Ferro e l'orologio ha già sincronizzato. Vale per gli allenamenti degli ultimi 7 giorni.")}</span>
            </span>
          </label>
          {health.source === 'healthconnect' && <HealthConnectStatusBox health={health} />}
          {health.unsent > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>{health.unsent === 1 ? t('1 allenamento non è stato inviato.') : t('{n} allenamenti non sono stati inviati.', { n: health.unsent })}</span>
              <Button size="sm" disabled={health.busy} onClick={() => void health.syncAllSessions()}>{health.busy ? t('Invio…') : t('Invia ora')}</Button>
            </div>
          )}
          {health.source === 'healthconnect' && (
            <label className="flex items-start gap-3 rounded-xl bg-ink p-3">
              <Switch className="mt-0.5" checked={health.autoMeals} onChange={(e) => health.setAutoMeals(e.target.checked)} />
              <span>
                <span className="block font-semibold">{t('Invia pasti e acqua a Health Connect')}</span>
                <span className="block text-sm text-muted">{t("Le calorie di ogni pasto e l'acqua che segni. Health Connect ti chiede i nuovi permessi. Le modifiche e le cancellazioni fatte dopo l'invio restano solo in Ferro; macro, fibre e zuccheri restano solo nell'app.")}</span>
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <Button icon={<Scale className="h-4 w-4" />} disabled={health.busy} onClick={() => void importBody()}>{health.busy ? t('Importo…') : t('Importa pesate (30 giorni)')}</Button>
            {health.source === 'healthconnect' && <Button disabled={health.busy} onClick={() => void consent.ensure().then((ok) => { if (ok) void health.importWatch(); })}>{t("Importa dall'orologio (14 giorni)")}</Button>}
            {health.source === 'healthconnect' && <Button icon={<ExternalLink className="h-4 w-4" />} onClick={() => void openHealthConnectSettings()}>{t('Permessi')}</Button>}
            <Button variant="ghost" onClick={health.disconnect}>{t('Scollega {app}', { app: 'Health Connect' })}</Button>
          </div>
          <button type="button" className="text-sm text-plate underline" aria-expanded={showInfo} onClick={() => setShowInfo((v) => !v)}>{t('Cosa fa Ferro con {app}', { app: 'Health Connect' })}</button>
          {showInfo && <div className="text-muted"><HealthConnectDisclosure /></div>}
        </div>
      )}
    </section>
  );
}
