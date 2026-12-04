import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Button } from '../ui/Button';
import { authErrorMessage, resetPassword, signInWithEmail, signUpWithEmail } from '../../services/firebase';
import { t } from '../../lib/i18n';
import { emailFormError, type EmailMode } from '../../lib/emailAuth';

type Mode = EmailMode;

interface Props {
  /** dopo l'accesso o la registrazione riuscita; `verificationSent` solo per la registrazione */
  onDone: (user: User, created: boolean, verificationSent?: boolean) => void;
  onCancel: () => void;
}

/** Accesso, registrazione e nuova password con email: nessun servizio esterno oltre a Firebase. */
export function EmailAuth({ onDone, onCancel }: Props) {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const invalid = emailFormError(mode, email, password);
    setError(invalid);
    setInfo(null);
    if (invalid) return;
    setBusy(true);
    try {
      if (mode === 'reset') {
        // senza la protezione di Firebase contro l'elenco degli indirizzi, un indirizzo sconosciuto dà errore: non lo si dice
        await resetPassword(email).catch((err: { code?: string }) => {
          if (!String(err?.code).includes('user-not-found')) throw err;
        });
        setInfo(t('Se esiste un account con questo indirizzo, ti abbiamo mandato un link per scegliere una nuova password. Arriva da «noreply» in pochi minuti: se non la vedi, guarda nella posta indesiderata o in Promozioni.'));
        setMode('signin');
      } else if (mode === 'signup') {
        const { user, verificationSent } = await signUpWithEmail(email, password, name);
        onDone(user, true, verificationSent);
      } else {
        onDone(await signInWithEmail(email, password), false);
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === 'signup' ? t('Crea un account') : mode === 'reset' ? t('Nuova password') : t('Accedi con email');
  const action = mode === 'signup' ? t('Crea account') : mode === 'reset' ? t('Manda il link') : t('Accedi');

  return (
    <form className="space-y-3 rounded-2xl border border-line p-4" onSubmit={(e) => void submit(e)} noValidate aria-label={title}>
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {mode === 'signup' && (
        <div>
          <label className="label" htmlFor="ea-name">{t('Nome (facoltativo)')}</label>
          <input id="ea-name" className="field" autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </div>
      )}
      <div>
        <label className="label" htmlFor="ea-email">{t('Email')}</label>
        <input id="ea-email" className="field" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      {mode !== 'reset' && (
        <div>
          <label className="label" htmlFor="ea-password">{t('Password')}</label>
          <input
            id="ea-password"
            className="field"
            type="password"
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === 'signup' && <p className="mt-1 text-xs text-faint">{t('Almeno 8 caratteri.')}</p>}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      {info && <p role="status" className="text-sm text-muted">{info}</p>}
      <Button type="submit" block variant="primary" disabled={busy}>{busy ? t('Attendi…') : action}</Button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        {mode === 'signin' ? (
          <>
            <button type="button" className="underline" onClick={() => switchTo('signup')}>{t('Non hai un account? Registrati')}</button>
            <button type="button" className="underline" onClick={() => switchTo('reset')}>{t('Password dimenticata?')}</button>
          </>
        ) : (
          <button type="button" className="underline" onClick={() => switchTo('signin')}>{t('Hai già un account? Accedi')}</button>
        )}
        <button type="button" className="text-muted underline" onClick={onCancel}>{t('Annulla')}</button>
      </div>
    </form>
  );
}
