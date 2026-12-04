import { useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { Button } from '../ui/Button';
import { useToast } from '../ui/Toast';
import { addPassword, authErrorMessage, hasGoogle, hasPassword, linkGoogle, resendVerification } from '../../services/firebase';
import { MIN_PASSWORD } from '../../lib/emailAuth';
import { t } from '../../lib/i18n';

/** Metodi di accesso dell'account: Google, email e password, e come aggiungere quello che manca. */
export function SignInMethods({ user }: { user: User }) {
  const toast = useToast();
  const [, refresh] = useState(0);
  const [adding, setAdding] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const google = hasGoogle(user);
  const withPassword = hasPassword(user);

  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      toast(ok);
      setAdding(false);
      setPassword('');
      refresh((n) => n + 1);
    } catch (err) {
      const msg = authErrorMessage(err);
      if (msg !== t('Accesso annullato.')) toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const savePassword = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < MIN_PASSWORD) return toast(t('La password deve avere almeno 8 caratteri.'), 'error');
    void run(() => addPassword(password), t('Password aggiunta: ora puoi entrare anche con email e password.'));
  };

  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-sm font-semibold">{t('Metodi di accesso')}</p>
      <ul className="space-y-1 text-sm text-muted">
        {google && <li>{t('Google')}</li>}
        {withPassword && <li>{t('Email e password')}{user.emailVerified ? '' : ` · ${t('email non verificata')}`}</li>}
      </ul>
      {withPassword && !user.emailVerified && (
        <Button size="sm" disabled={busy} onClick={() => void run(resendVerification, t('Email di verifica inviata a {email}. Se non la vedi, guarda nella posta indesiderata.', { email: user.email ?? '' }))}>
          {t("Invia di nuovo l'email di verifica")}
        </Button>
      )}
      {!google && (
        <>
          <p className="text-sm text-muted">{t('Collega Google per entrare con un tocco e per usare il foglio del coach.')}</p>
          <Button size="sm" disabled={busy} onClick={() => void run(linkGoogle, t('Google collegato al tuo account.'))}>{t('Collega Google')}</Button>
        </>
      )}
      {!withPassword && user.email && (adding ? (
        <form className="space-y-2" onSubmit={savePassword}>
          <label className="label" htmlFor="sm-password">{t('Nuova password per {email}', { email: user.email })}</label>
          <input id="sm-password" className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" variant="primary" disabled={busy}>{t('Salva password')}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>{t('Annulla')}</Button>
          </div>
        </form>
      ) : (
        <Button size="sm" disabled={busy} onClick={() => setAdding(true)}>{t('Aggiungi una password')}</Button>
      ))}
    </div>
  );
}

/** Eliminazione dell'account: chi entra solo con la password la riscrive (Firebase lo chiede per sicurezza). */
export function DeleteAccount({ user, onDelete }: { user: User; onDelete: (password?: string) => void }) {
  const needsPassword = hasPassword(user) && !hasGoogle(user);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState('');
  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-sm text-muted">{t("Eliminando l'account cancelli per sempre scheda, allenamenti, misure, pasti e dieta, dal cloud e da questo dispositivo.")}</p>
      {needsPassword && asking ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (password) onDelete(password); }}>
          <label className="label" htmlFor="da-password">{t('Scrivi la password per confermare')}</label>
          <input id="da-password" className="field" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" variant="danger" disabled={!password}>{t('Elimina account e dati')}</Button>
            <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>{t('Annulla')}</Button>
          </div>
        </form>
      ) : (
        <Button variant="danger" onClick={() => (needsPassword ? setAsking(true) : onDelete())}>{t('Elimina account e dati')}</Button>
      )}
    </div>
  );
}
