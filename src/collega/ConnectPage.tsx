import { useEffect, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Logo } from '../components/layout/Logo';
import { EmailAuth } from '../components/onboarding/EmailAuth';
import { Button } from '../components/ui/Button';
import { recordAuthResult } from '../lib/authProbe';
import { hasValidConsent, normalizeConsent } from '../lib/consent';
import { t } from '../lib/i18n';
import { PRIVACY_URL } from '../lib/links';
import { authErrorMessage, db, logout, signInWithGoogle, watchAuth } from '../services/firebase';

/**
 * /collega/: l'assistente (Claude, ChatGPT, Gemini) manda qui la persona, che entra in Ferro e decide che cosa condividere.
 * I controlli veri li fa il server (api/_lib/mcp/oauth.js): questa pagina mostra chi chiede e raccoglie il consenso.
 */
const PARAMS = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource'];

interface Client { nome: string; fornitore: string; ritorno: string; locale: boolean }
interface OAuthError { error?: string; error_description?: string }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: 'no-store', ...init });
  const body = (await res.json().catch(() => ({}))) as T & OAuthError;
  if (res.ok) return body;
  if (res.status === 503) throw new Error(t('Il collegamento non è disponibile in questo momento. Riprova più tardi.'));
  if (res.status === 401) throw new Error(t('L’accesso a Ferro è scaduto: esci, rientra e riprova.'));
  throw new Error(t('Questa richiesta di collegamento non è valida. Torna nell’assistente e riprova da lì.'));
}

export function ConnectPage() {
  const [request] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    return Object.fromEntries(PARAMS.flatMap((k) => { const v = q.get(k); return v === null ? [] : [[k, v]]; }));
  });
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState('');
  /** undefined = non si sa ancora se c'è un accesso */
  const [user, setUser] = useState<User | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = watchAuth((u) => { recordAuthResult(!!u); setUser(u); });
    return unsubscribe;
  }, []);
  useEffect(() => {
    call<Client>(`/api/oauth/cliente?${new URLSearchParams(request)}`).then(setClient, (e: Error) => setError(e.message));
  }, [request]);

  if (error) return <Frame title={t('Collega un assistente')}><p role="alert" className="text-[15px]">{error}</p></Frame>;
  if (!client || user === undefined) return <Frame title={t('Collega un assistente')}><p className="text-muted" aria-busy="true">{t('Caricamento')}…</p></Frame>;
  return (
    <Frame title={t('Collegare {nome} a Ferro?', { nome: client.nome })}>
      <p className={client.locale ? 'rounded-xl border border-plate/50 bg-plate/10 p-3 text-[15px]' : 'text-[15px] text-muted'}>
        {client.locale
          ? t('La richiesta arriva da un programma su questo computer. Continua solo se l’hai avviata tu adesso.')
          : t('Dopo la conferma torni su {sito}. Continua solo se hai iniziato tu il collegamento.', { sito: client.ritorno })}
      </p>
      {user ? <Consent user={user} request={request} client={client} /> : <SignIn name={client.nome} />}
    </Frame>
  );
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="pt-safe pb-safe flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-md space-y-5">
        <Logo className="h-12 w-12" />
        <h1 className="font-display text-3xl font-bold leading-tight">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function SignIn({ name }: { name: string }) {
  const [withEmail, setWithEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const google = async () => {
    setBusy(true);
    setError('');
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <p className="text-[15px]">{t('Prima entra con il tuo account Ferro. {nome} non vede la tua password.', { nome: name })}</p>
      <Button block size="lg" variant="primary" disabled={busy} onClick={() => void google()}>{busy ? t('Accesso in corso…') : t('Accedi con Google')}</Button>
      {withEmail ? <EmailAuth onDone={() => undefined} onCancel={() => setWithEmail(false)} /> : <Button block size="lg" onClick={() => setWithEmail(true)}>{t('Usa email e password')}</Button>}
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
    </div>
  );
}

function Consent({ user, request, client }: { user: User; request: Record<string, string>; client: Client }) {
  /** null = non ancora letto */
  const [healthAllowed, setHealthAllowed] = useState<boolean | null>(null);
  const [health, setHealth] = useState(false);
  const [propose, setPropose] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    setHealth(false);
    setHealthAllowed(null);
    getDoc(doc(db, 'users', user.uid)).then(
      (snap) => { if (current) setHealthAllowed(hasValidConsent(normalizeConsent(snap.data()?.consent?.health))); },
      () => { if (current) setHealthAllowed(false); }
    );
    return () => { current = false; };
  }, [user]);

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      const { vai } = await call<{ vai: string }>('/api/oauth/approva', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ richiesta: request, rinnovo: user.refreshToken, salute: health, proposte: propose, fuso: Intl.DateTimeFormat().resolvedOptions().timeZone })
      });
      window.location.assign(vai);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('errore sconosciuto'));
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-[15px]">
        {t('Connesso come')} <strong className="break-words">{user.displayName || user.email}</strong>{' '}
        <button type="button" className="min-h-9 text-sm text-muted underline" onClick={() => void logout()}>{t('Cambia account')}</button>
      </p>
      <fieldset className="space-y-2">
        <legend className="mb-2 font-semibold">{t('Che cosa può fare')}</legend>
        <Choice checked disabled label={t('Leggere gli allenamenti')} hint={t('Senza note sugli esercizi e frequenza cardiaca, e senza la scheda del foglio del coach e gli allenamenti fatti con quella. Serve sempre.')} />
        <Choice
          checked={health}
          disabled={!healthAllowed}
          onChange={setHealth}
          label={t('Leggere i dati sulla salute')}
          hint={healthAllowed === false
            ? t('Per attivarlo dai prima in Ferro il consenso ai dati sulla salute: te lo chiede quando salvi un pasto o una misura.')
            : t('Acconsento a far leggere a {nome} pasti, dieta, acqua, peso, misure, frequenza cardiaca e note sugli esercizi. Serve anche per preparare pasti e misure.', { nome: client.nome })}
        />
        <Choice checked={propose} onChange={setPropose} label={t('Preparare cose da confermare')} hint={t('Pasti, allenamenti e schede restano in attesa: si salvano solo se li confermi in Ferro.')} />
      </fieldset>
      <p className="text-sm text-muted">
        {t('Quello che {nome} legge passa a {fornitore}, che lo tratta secondo le sue condizioni: in base al tuo piano e alle tue impostazioni può conservarlo e usarlo per migliorare i suoi servizi. Puoi scollegarlo quando vuoi da Account e dati.', { nome: client.nome, fornitore: client.fornitore })}{' '}
        <a href={PRIVACY_URL} target="_blank" rel="noopener" className="underline">{t('Informativa')}</a>
      </p>
      {error && <p role="alert" className="text-sm text-stop">{error}</p>}
      <div className="flex gap-2">
        <Button className="flex-1" size="lg" disabled={busy} onClick={() => window.location.assign('/app/')}>{t('Annulla')}</Button>
        <Button className="flex-1" size="lg" variant="primary" disabled={busy || healthAllowed === null} onClick={() => void connect()}>{busy ? t('Collego…') : t('Collega')}</Button>
      </div>
    </div>
  );
}

function Choice({ checked, disabled, onChange, label, hint }: { checked: boolean; disabled?: boolean; onChange?: (v: boolean) => void; label: string; hint: string }) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-[15px]">
      <input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-plate" checked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} />
      <span><span className="block font-semibold">{label}</span><span className="block text-sm text-muted">{hint}</span></span>
    </label>
  );
}
