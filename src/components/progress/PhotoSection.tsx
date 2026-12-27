import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Plus, Trash2 } from '../ui/icons';
import type { PhotoDraft, PhotoShareApi } from '../../hooks/usePhotoShare';
import { PHOTO_CONSENT_VERSION, POSES, driveFileUrl, hasPhotoConsent, isEmail, type PhotoPose } from '../../lib/photos';
import { formatDate } from '../../lib/ids';
import { PRIVACY_URL } from '../../lib/links';
import { Button, IconButton } from '../ui/Button';
import { Sheet } from '../ui/Sheet';
import { t } from '../../lib/i18n';

const poseLabel = (p: PhotoPose) => ({ front: t('Fronte'), side: t('Lato'), back: t('Schiena') })[p];

interface Props {
  api: PhotoShareApi;
  /** account e foglio del coach collegati */
  ready: boolean;
  currentWeek: number;
  totalWeeks: number;
}

/** Progressi → Misure: foto dei progressi mandate al coach. */
export function PhotoSection({ api, ready, currentWeek, totalWeeks }: Props) {
  const [open, setOpen] = useState(false);
  const { photos, busy } = api;
  return (
    <section className="card min-w-0 space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">{t('Foto per il coach')}</h2>
        {ready && <Button icon={<Plus className="h-4 w-4" />} disabled={busy} onClick={() => setOpen(true)}>{t('Nuove foto')}</Button>}
      </div>
      <p className="text-sm text-muted">
        {ready
          ? t('Fronte, lato e schiena: restano nel tuo Google Drive, le vede solo il coach e nel suo foglio arriva il collegamento.')
          : t('Per mandare le foto al coach, accedi con Google e collega il suo foglio dalla sezione Scheda.')}
      </p>
      {photos.entries.length > 0 && (
        <ul className="divide-y divide-line/60">
          {[...photos.entries].reverse().map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{formatDate(e.date)} · {t('Settimana {n}', { n: e.week })}</p>
                <p className="flex flex-wrap gap-x-4 text-[15px]">
                  {POSES.filter((p) => e.files[p]).map((p) => (
                    <a key={p} href={driveFileUrl(e.files[p]!)} target="_blank" rel="noopener" className="inline-flex min-h-9 items-center gap-1 underline">
                      {poseLabel(p)} <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </p>
                {e.note && <p className="text-sm text-muted">{e.note}</p>}
              </div>
              <IconButton label={t('Elimina foto')} disabled={busy} onClick={() => window.confirm(t('Eliminare queste foto dal tuo Google Drive? Il coach non potrà più aprirle. Non si può annullare.')) && void api.remove(e)}>
                <Trash2 className="h-4 w-4" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      <Sheet open={open} onClose={() => !busy && setOpen(false)} title={t('Foto per il coach')}>
        {hasPhotoConsent(photos)
          ? <PhotoForm api={api} currentWeek={currentWeek} totalWeeks={totalWeeks} onDone={() => setOpen(false)} />
          : <PhotoConsent onAccept={() => api.save({ consent: { version: PHOTO_CONSENT_VERSION, at: new Date().toISOString() } })} onCancel={() => setOpen(false)} />}
      </Sheet>
    </section>
  );
}

/** Testo da tenere allineato a site/privacypolicy.html. Caselle mai preselezionate. */
function PhotoConsent({ onAccept, onCancel }: { onAccept: () => void; onCancel: () => void }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  return (
    <div className="space-y-4 text-[15px]">
      <p>{t('Le foto del tuo corpo sono dati delicati. Prima di mandarle, ecco cosa succede.')}</p>
      <ul className="space-y-2 pl-5 [list-style:disc]">
        <li>{t('Stanno in una cartella del tuo Google Drive. Ferro non ne tiene una copia: salva solo date, note e collegamenti.')}</li>
        <li>{t('Le può aprire solo il coach, con l’indirizzo email che scrivi tu. Chi vede il foglio ma non ha quell’accesso trova solo data, peso, nota e collegamenti.')}</li>
        <li>{t('Puoi togliere l’accesso o eliminare tutto quando vuoi. Ferro non può però impedire che il coach faccia uno screenshot.')}</li>
      </ul>
      <Check checked={adult} onChange={setAdult}>{t('Ho almeno 18 anni.')}</Check>
      <Check checked={agree} onChange={setAgree}>
        {t('Acconsento a condividere le mie foto con il coach, come descritto nell’')}<a href={PRIVACY_URL} target="_blank" rel="noopener" className="text-plate underline">{t('informativa')}</a>.
      </Check>
      <div className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('Non ora')}</Button>
        <Button variant="primary" disabled={!adult || !agree} onClick={onAccept}>{t('Acconsento')}</Button>
      </div>
    </div>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3 rounded-xl bg-ink p-3">
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-plate" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

function PhotoForm({ api, currentWeek, totalWeeks, onDone }: { api: PhotoShareApi; currentWeek: number; totalWeeks: number; onDone: () => void }) {
  const { photos, busy } = api;
  const [email, setEmail] = useState(photos.coachEmail ?? '');
  const [week, setWeek] = useState(currentWeek);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState<PhotoDraft['photos']>({});
  const validEmail = isEmail(email);
  const sharesOld = photos.entries.length > 0 && (!photos.permissionId || email.trim().toLowerCase() !== photos.coachEmail);

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !validEmail) return;
        if (await api.send({ week, note, photos: draft }, email)) onDone();
      }}
    >
      <p className="text-sm text-muted">{t('Stessa luce, stessa distanza e stessa posa ogni volta: il confronto è più facile. Ne basta anche una.')}</p>
      {POSES.map((p) => (
        <PosePicker key={p} label={poseLabel(p)} disabled={busy} value={draft[p]} onChange={(v) => setDraft((d) => ({ ...d, [p]: v }))} />
      ))}
      <div>
        <label className="label" htmlFor="ph-week">{t('Settimana')}</label>
        <select id="ph-week" className="field" value={week} onChange={(e) => setWeek(Number(e.target.value))}>
          {Array.from({ length: totalWeeks }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{t('Settimana {n}', { n: w })}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="ph-note">{t('Nota per il coach')}</label>
        <input id="ph-note" className="field" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Es. mattina, a digiuno')} />
      </div>
      <div>
        <label className="label" htmlFor="ph-email">{t('Email Google del coach')}</label>
        <input id="ph-email" type="email" className="field" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        <p className="mt-1 text-sm text-muted">
          {sharesOld
            ? t('Questo indirizzo potrà aprire anche le foto già inviate.')
            : t('Controllala bene: chi la usa potrà vedere le foto. La prima volta Google gli manda un’email.')}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button disabled={busy} onClick={onDone}>{t('Annulla')}</Button>
        <Button type="submit" variant="primary" disabled={busy || !validEmail || !POSES.some((p) => draft[p])}>{busy ? t('Invio…') : t('Invia al coach')}</Button>
      </div>
    </form>
  );
}

type Picked = NonNullable<PhotoDraft['photos'][PhotoPose]>;

function PosePicker({ label, value, disabled, onChange }: { label: string; value?: Picked; disabled: boolean; onChange: (v: Picked | undefined) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string>();
  const [broken, setBroken] = useState(false);
  const file = value?.file;
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => { URL.revokeObjectURL(next); };
  }, [file]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBroken(false);
    onChange({ file: f, cutTop: 0 });
  };

  return (
    <fieldset className="space-y-2 rounded-xl border border-line p-3" disabled={disabled}>
      <legend className="px-1 font-semibold">{label}</legend>
      {value && url && (
        <>
          <img
            src={url} alt={t('Anteprima: {posa}', { posa: label })} className="mx-auto max-h-64 rounded-lg"
            style={{ clipPath: `inset(${value.cutTop * 100}% 0 0 0)` }}
            onError={() => { setBroken(true); onChange(undefined); }}
          />
          <label className="block text-sm">
            <span className="text-muted">{t('Taglia in alto, per non mostrare il viso')}</span>
            <input type="range" min={0} max={50} value={Math.round(value.cutTop * 100)} onChange={(e) => onChange({ ...value, cutTop: Number(e.target.value) / 100 })} className="block h-9 w-full accent-plate" />
          </label>
        </>
      )}
      {broken && <p role="alert" className="text-sm text-stop">{t('Non riesco a leggere questa foto.')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => camera.current?.click()}>{t('Scatta')}</Button>
        <Button size="sm" onClick={() => gallery.current?.click()}>{t('Scegli dalla galleria')}</Button>
        {value && <Button size="sm" variant="ghost" onClick={() => onChange(undefined)}>{t('Togli')}</Button>}
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" aria-label={t('Scatta: {posa}', { posa: label })} onChange={pick} />
      <input ref={gallery} type="file" accept="image/*" className="hidden" aria-label={t('Galleria: {posa}', { posa: label })} onChange={pick} />
    </fieldset>
  );
}
