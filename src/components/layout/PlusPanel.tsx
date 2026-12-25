import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePlus } from '../../hooks/usePlus';
import { ACCENTS, DIGITS, getStyle, setStyle, subscribeTheme, type AccentName, type DigitsName } from '../../lib/theme';
import { SOUND_PACKS } from '../../lib/soundPacks';
import { getFeedback, previewPack, setFeedback, subscribeFeedback, unlockAudio } from '../../lib/sound';
import { DND_PEOPLE, DND_PROFILES, getDnd, setDnd, subscribeDnd, type DndPeople, type DndProfile, type DndProfileId } from '../../lib/dnd';
import { dndAvailable, dndStatus, openDndAccess, retryDnd, type DndStatus } from '../../services/dnd';
import { Segmented } from '../ui/Segmented';
import { Button } from '../ui/Button';
import { Check } from '../ui/icons';
import { t } from '../../lib/i18n';

const SWATCH: Record<Exclude<AccentName, 'tema'>, string> = { oceano: '#5ab0ff', viola: '#b795ff', rosa: '#ff85b1', turchese: '#2fd1c5' };
/** Come in index.css: serve per mostrare ogni stile di cifre prima di sceglierlo. */
const DIGITS_FONT: Record<Exclude<DigitsName, 'tema'>, string> = {
  led: '800 1.75rem "Doto"', macchina: '700 1.5rem "Space Mono"', strette: '700 1.75rem "Barlow Condensed"', tonde: '700 1.5rem "Bricolage Grotesque"'
};

/** Ferro Plus: stile, suoni e Non disturbare. Senza Plus non mostra niente. */
export function PlusPanel() {
  const plus = usePlus();
  if (!plus) return null;
  return (
    <section className="space-y-5 border-t border-line pt-5" aria-label="Ferro Plus">
      <div>
        <h3 className="font-display text-lg font-semibold">Ferro Plus</h3>
        <p className="text-sm text-muted">{t('Funzioni in prova, visibili solo al tuo account. Il metronomo è in Allenamento, statistiche avanzate e obiettivi in Progressi.')}</p>
      </div>
      <StyleSettings />
      <SoundSettings />
      <DndSettings />
    </section>
  );
}

function StyleSettings() {
  const style = useSyncExternalStore(subscribeTheme, getStyle);
  const option = (on: boolean) => `relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-sm font-semibold transition ${on ? 'border-plate-text ring-1 ring-plate-text' : 'border-line hover:border-faint'}`;
  return (
    <>
      <div>
        <p className="label">{t('Colore')}</p>
        <div role="radiogroup" aria-label={t('Colore')} className="grid grid-cols-3 gap-2">
          {ACCENTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={style.accent === a.id} onClick={() => setStyle({ accent: a.id })} className={option(style.accent === a.id)}>
              <span className="h-5 w-5 rounded-full border border-line" style={{ background: a.id === 'tema' ? 'linear-gradient(135deg, var(--color-chalk) 50%, var(--color-raised) 50%)' : SWATCH[a.id] }} aria-hidden="true" />
              {t(a.label)}
            </button>
          ))}
        </div>
        <p className="mt-2 text-sm text-muted">{t('Il colore vale con ogni tema. L’icona cambia nel browser e per chi aggiunge ora Ferro alla schermata Home, non nell’app Android.')}</p>
      </div>
      <div>
        <p className="label">{t('Cifre')}</p>
        <div role="radiogroup" aria-label={t('Cifre')} className="grid grid-cols-3 gap-2">
          {DIGITS.map((d) => (
            <button key={d.id} type="button" role="radio" aria-checked={style.digits === d.id} onClick={() => setStyle({ digits: d.id })} className={option(style.digits === d.id)}>
              <span aria-hidden="true" className="leading-none" style={{ font: d.id === 'tema' ? '700 1.5rem var(--font-sans)' : DIGITS_FONT[d.id] }}>82,5</span>
              <span className="text-center leading-tight">{t(d.label)}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function SoundSettings() {
  const feedback = useSyncExternalStore(subscribeFeedback, getFeedback);
  return (
    <div>
      <p className="label">{t('Raccolta di suoni')}</p>
      <Segmented
        label={t('Raccolta di suoni')}
        value={feedback.pack}
        onChange={(pack) => { unlockAudio(); setFeedback({ pack }); previewPack(pack); }}
        options={SOUND_PACKS.map((p) => ({ value: p.id, label: t(p.label) }))}
      />
      {!feedback.sound && <p className="mt-2 text-sm text-muted">{t('I suoni sono spenti in Aspetto: qui senti solo l’anteprima.')}</p>}
    </div>
  );
}

function DndSettings() {
  const prefs = useSyncExternalStore(subscribeDnd, getDnd);
  const [status, setStatus] = useState<DndStatus | null>(null);
  const [profile, setProfile] = useState<DndProfileId>('pesi');
  // tornando dalle impostazioni di Android il permesso può essere cambiato
  useEffect(() => {
    let alive = true;
    const read = () => void dndStatus().then((s) => {
      if (!alive) return;
      setStatus(s);
      if (s?.granted) retryDnd();
    });
    read();
    const onVisible = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const title = <p className="font-semibold">{t('Non disturbare durante l’allenamento')}</p>;
  if (!dndAvailable()) return <div>{title}<p className="text-sm text-muted">{t('Funziona solo nell’app Android.')}</p></div>;
  if (status && !status.supported) return <div>{title}<p className="text-sm text-muted">{t('Serve Android 10 o più recente.')}</p></div>;

  const current = prefs.profiles[profile];
  const patch = (p: Partial<DndProfile>) => setDnd({ ...prefs, profiles: { ...prefs.profiles, [profile]: { ...current, ...p } } });
  const people = (label: string, value: DndPeople, onChange: (v: DndPeople) => void) => (
    <label className="block">
      <span className="label">{label}</span>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value as DndPeople)}>
        {DND_PEOPLE.map((o) => <option key={o.id} value={o.id}>{t(o.label)}</option>)}
      </select>
    </label>
  );
  const toggle = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <label className="flex min-h-11 items-center justify-between gap-3">
      <span>{label}</span>
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-plate" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );

  return (
    <div className="space-y-3">
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>
          {title}
          <span className="block text-sm text-muted">{t('Si accende alla prima serie e si spegne con Concludi, o da solo dopo 4 ore.')}</span>
        </span>
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0 accent-plate"
          aria-label={t('Non disturbare durante l’allenamento')}
          checked={prefs.enabled}
          onChange={(e) => {
            setDnd({ ...prefs, enabled: e.target.checked });
            if (e.target.checked && status && !status.granted) void openDndAccess();
          }}
        />
      </label>
      {prefs.enabled && status && !status.granted && (
        <div className="space-y-2 rounded-xl border border-line p-3">
          <p className="text-sm text-muted">{t('Android chiede il tuo permesso: nell’elenco che si apre, accendi Ferro.')}</p>
          <Button onClick={() => void openDndAccess()}>{t('Apri le impostazioni')}</Button>
        </div>
      )}
      {prefs.enabled && status?.granted && <p className="flex items-center gap-1.5 text-sm text-go"><Check className="h-4 w-4" />{t('Permesso concesso')}</p>}
      {prefs.enabled && (
        <>
          <Segmented label={t('Profilo')} value={profile} onChange={setProfile} options={DND_PROFILES.map((p) => ({ value: p.id, label: t(p.label) }))} />
          {profile === 'lezioni' && <p className="text-sm text-muted">{t('Per le lezioni si accende a mano, dalla lezione di oggi in Allenamento, e si spegne alla fine.')}</p>}
          <div className="grid grid-cols-2 gap-3">
            {people(t('Chiamate da'), current.calls, (calls) => patch({ calls }))}
            {people(t('Messaggi da'), current.messages, (messages) => patch({ messages }))}
          </div>
          {toggle(t('Chi richiama subito'), current.repeatCallers, (repeatCallers) => patch({ repeatCallers }))}
          {toggle(t('Promemoria ed eventi'), current.reminders, (reminders) => patch({ reminders }))}
          {toggle(t('Musica e video'), current.media, (media) => patch({ media }))}
          <p className="text-sm text-muted">{t('Le sveglie e l’avviso di fine recupero passano sempre. Per far passare una singola app usa le modalità «Ferro» nelle impostazioni del telefono.')}</p>
        </>
      )}
    </div>
  );
}
