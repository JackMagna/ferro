import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
  type UserCredential
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  writeBatch
} from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { readJSON, removeKey, writeJSON } from '../lib/storage';
import { lang, t } from '../lib/i18n';
import { USAGE_KEYS } from '../lib/usage';
// prima di getAuth: guarda se c'è un accesso salvato, per la diagnostica e per non mostrare l'accesso troppo presto
import '../lib/authProbe';

/**
 * Test automatici (VITE_FIREBASE_EMULATOR=1): accesso e database sono gli emulatori Firebase su questo PC,
 * con un progetto finto «demo-ferro». Nessun dato vero e nessun account Google vero.
 */
const EMULATOR = import.meta.env.VITE_FIREBASE_EMULATOR === '1';

/**
 * Configurazione del progetto Firebase. I valori qui sotto identificano il progetto e non sono segreti;
 * la chiave API arriva da VITE_FIREBASE_API_KEY (Vercel, secret FIREBASE_API_KEY su GitHub, .env.local in locale),
 * così non sta nel repository. Ogni valore si può sovrascrivere con la sua variabile VITE_FIREBASE_*.
 */
const env = import.meta.env;
const firebaseConfig = {
  // senza chiave Firebase si blocca all'avvio: un segnaposto fa aprire l'app (l'accesso poi fallisce)
  apiKey: env.VITE_FIREBASE_API_KEY || 'chiave-mancante',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'gen-lang-client-0984682805.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0984682805',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0984682805.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '445184633118',
  appId: env.VITE_FIREBASE_APP_ID || '1:445184633118:web:e4ecd058135e53b3ef010f'
};
/** ID client OAuth «Applicazione web» (non segreto): di riserva se manca VITE_GOOGLE_WEB_CLIENT_ID */
const OAUTH_CLIENT_ID = '445184633118-0npptrge6logrpgvkg3m5k3l52s354n3.apps.googleusercontent.com';
if (!EMULATOR && !env.VITE_FIREBASE_API_KEY && env.MODE !== 'test') console.error('[Ferro] VITE_FIREBASE_API_KEY mancante: accesso e sincronizzazione non funzioneranno.');

export const app = initializeApp(EMULATOR ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-ferro', appId: 'demo-app' } : firebaseConfig);
export const auth = getAuth(app);
// email di verifica e di nuova password nella lingua dell'app
auth.languageCode = lang;
if (EMULATOR) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

/**
 * Cache locale persistente: l'app funziona offline e le scritture vengono
 * inviate quando torna la rete. ignoreUndefinedProperties evita errori
 * sui campi facoltativi lasciati vuoti.
 */
export const db = initializeFirestore(
  app,
  {
    ignoreUndefinedProperties: true,
    // alcune reti mobili bloccano lo streaming: in quel caso passa a richieste normali
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  },
  EMULATOR ? undefined : env.VITE_FIREBASE_DATABASE_ID || undefined
);
if (EMULATOR) connectFirestoreEmulator(db, '127.0.0.1', 8080);

/**
 * Il login Firebase non conserva il token OAuth di Google: dura circa un'ora e si perde ricaricando la pagina.
 * Ogni servizio (Sheets, Google Health) ha i suoi permessi e il suo token, salvato con la scadenza.
 * Quando scade si ricollega Google con un tocco (popup).
 */
export type GoogleService = 'sheets' | 'health';

const HEALTH = 'https://www.googleapis.com/auth/googlehealth';
export const SCOPES: Record<GoogleService, string[]> = {
  sheets: ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/drive.file'],
  health: [
    `${HEALTH}.health_metrics_and_measurements.readonly`, // legge peso, massa grassa, frequenza cardiaca
    `${HEALTH}.health_metrics_and_measurements.writeonly`, // scrive peso e massa grassa
    `${HEALTH}.activity_and_fitness.writeonly`, // registra gli allenamenti
    `${HEALTH}.nutrition.writeonly` // registra i pasti
  ]
};

function provider(service?: GoogleService) {
  const p = new GoogleAuthProvider();
  if (service) SCOPES[service].forEach((s) => p.addScope(s));
  return p;
}

const TOKEN_TTL_MS = 55 * 60 * 1000;
const tokenKey = (service: GoogleService) => `irontrack:google-token:${service}`;

interface StoredToken {
  token: string;
  expiresAt: number;
  uid: string;
}

export function getValidGoogleToken(service: GoogleService = 'sheets'): string | null {
  const stored = readJSON<StoredToken | null>(tokenKey(service), null);
  if (!stored || stored.uid !== auth.currentUser?.uid) return null;
  return stored.expiresAt > Date.now() + 30_000 ? stored.token : null;
}

function storeToken(service: GoogleService, user: User, token: string | undefined) {
  if (token) writeJSON(tokenKey(service), { token, uid: user.uid, expiresAt: Date.now() + TOKEN_TTL_MS } satisfies StoredToken);
}

export class GoogleTokenExpiredError extends Error {
  constructor() {
    super(t('Il collegamento con Google è scaduto. Tocca "Ricollega Google" e riprova.'));
    this.name = 'GoogleTokenExpiredError';
  }
}

/* ---------- app Android: accesso Google nativo ---------- */
// Nella WebView di Android il popup di Google non funziona: si usa l'accesso del sistema
// (Credential Manager, plugin @capgo/capacitor-social-login) e poi si entra in Firebase con le stesse credenziali.
// Serve l'ID client OAuth di tipo «Applicazione web» del progetto (non è un segreto): VITE_GOOGLE_WEB_CLIENT_ID.
const isNativeApp = () => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};
let nativeReady: Promise<void> | null = null;

/**
 * Test nell'app Android (solo con VITE_FIREBASE_EMULATOR=1): al posto dell'accesso Google del sistema,
 * un token finto che l'emulatore di Authentication accetta. L'utente lo sceglie il test in localStorage.
 */
function emulatorGoogleToken(): string {
  const u = readJSON<{ email: string; name: string } | null>('irontrack:test-google-user', null) ?? { email: 'mario.prova@example.com', name: 'Mario Prova' };
  return JSON.stringify({ sub: u.email, email: u.email, name: u.name, email_verified: true });
}

async function nativeGoogle(scopes: string[]): Promise<{ idToken: string | null; accessToken?: string }> {
  if (EMULATOR) return { idToken: emulatorGoogleToken(), accessToken: scopes.length ? 'token-di-prova' : undefined };
  // ID client OAuth «Applicazione web» del progetto: è già nella configurazione Firebase (non è un segreto);
  // la variabile d'ambiente serve solo per usarne un altro.
  const webClientId = (import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID as string | undefined) || OAUTH_CLIENT_ID;
  if (!webClientId) throw new Error(t("L'accesso con Google nell'app Android non è ancora configurato."));
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  nativeReady ??= SocialLogin.initialize({ google: { webClientId } });
  await nativeReady;
  let res;
  try {
    res = await SocialLogin.login({ provider: 'google', options: { scopes: ['email', 'profile', ...scopes] } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/cancel/i.test(msg)) throw Object.assign(new Error(t('Accesso annullato.')), { code: 'auth/popup-closed-by-user' });
    // di solito: firma dell'app (SHA-1) non registrata nel client OAuth Android del progetto
    throw new Error(t("Accesso con Google non riuscito nell'app Android ({motivo}). Se persiste, usa Ferro dal browser.", { motivo: msg }));
  }
  const r = res.result as { idToken?: string | null; accessToken?: { token?: string } | null };
  return { idToken: r.idToken ?? null, accessToken: r.accessToken?.token };
}

async function nativeSignIn(scopes: string[]): Promise<{ user: User; accessToken?: string }> {
  const { idToken, accessToken } = await nativeGoogle(scopes);
  if (auth.currentUser) return { user: auth.currentUser, accessToken };
  if (!idToken && !accessToken) throw new Error(t('Google non ha restituito le credenziali.'));
  const result = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken, accessToken));
  return { user: result.user, accessToken };
}

/**
 * Nell'app Android Google può restituire un token senza alcuni permessi (caselle non spuntate, o un permesso
 * dato prima e riusato): lo si controlla subito, così l'errore dice cosa manca invece di un generico «accesso negato».
 */
async function checkGrantedScopes(token: string, wanted: string[]) {
  let granted: string[];
  try {
    const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
    if (!res.ok) return; // controllo non disponibile: si prova comunque
    granted = String((await res.json()).scope ?? '').split(' ');
  } catch {
    return;
  }
  const missing = wanted.filter((s) => !granted.includes(s));
  if (missing.length) {
    const names = missing.map((s) => s.replace(/^https:\/\/www\.googleapis\.com\/auth\//, '')).join(', ');
    throw new Error(t('Google non ha concesso tutti i permessi (mancano: {nomi}). Riprova e spunta tutte le caselle; se non compaiono, revoca Ferro in myaccount.google.com → Sicurezza → App di terze parti e ricollega.', { nomi: names }));
  }
}

/** Accesso con Google. I permessi per Sheets o Google Health si chiedono solo quando servono. */
export async function signInWithGoogle(service?: GoogleService): Promise<User> {
  if (isNativeApp()) {
    const { user, accessToken } = await nativeSignIn(service ? SCOPES[service] : []);
    if (service && accessToken) await checkGrantedScopes(accessToken, SCOPES[service]);
    if (service) storeToken(service, user, accessToken);
    return user;
  }
  const result = await signInWithPopup(auth, provider(service));
  if (service) storeToken(service, result.user, GoogleAuthProvider.credentialFromResult(result)?.accessToken);
  return result.user;
}

/** Ottiene un token valido per il servizio, aprendo il popup di Google solo se necessario. */
export async function ensureGoogleToken(service: GoogleService = 'sheets'): Promise<string> {
  const existing = getValidGoogleToken(service);
  if (existing) return existing;
  if (isNativeApp()) {
    const { user, accessToken } = await nativeSignIn(SCOPES[service]);
    if (!accessToken) throw new Error(t('Google non ha restituito il permesso richiesto.'));
    await checkGrantedScopes(accessToken, SCOPES[service]);
    storeToken(service, user, accessToken);
    return accessToken;
  }
  const user = auth.currentUser;
  let result: UserCredential;
  if (!user) result = await signInWithPopup(auth, provider(service));
  else if (hasGoogle(user)) result = await reauthenticateWithPopup(user, provider(service));
  else {
    // account con email e password: si collega Google, che serve solo per il foglio o Google Health
    try {
      result = await linkWithPopup(user, provider(service));
    } catch (err) {
      // quell'account Google è già di un altro utente Ferro: il permesso per il foglio vale comunque
      const already = (err as { code?: string }).code === 'auth/credential-already-in-use';
      const token = already ? GoogleAuthProvider.credentialFromError(err as never)?.accessToken : undefined;
      if (!token) throw err;
      storeToken(service, user, token);
      return token;
    }
  }
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error(t('Google non ha restituito il permesso richiesto.'));
  storeToken(service, result.user, token);
  return token;
}

/**
 * Esegue una chiamata Google con il token giusto.
 * - interactive=true: se serve apre il popup di Google (da usare dopo un tocco dell'utente).
 * - interactive=false: non apre nulla; se il token è scaduto restituisce undefined.
 */
export async function withGoogleToken<T>(fn: (token: string) => Promise<T>, interactive = true, service: GoogleService = 'sheets'): Promise<T | undefined> {
  const quiet = getValidGoogleToken(service);
  if (!interactive && !quiet) return undefined;
  try {
    return await fn(quiet ?? (await ensureGoogleToken(service)));
  } catch (err) {
    if (!(err instanceof GoogleTokenExpiredError)) throw err;
    clearGoogleToken(service);
    if (!interactive) return undefined;
    return fn(await ensureGoogleToken(service));
  }
}

export function clearGoogleToken(service?: GoogleService) {
  (service ? [service] : (['sheets', 'health'] as GoogleService[])).forEach((s) => removeKey(tokenKey(s)));
}

export async function logout() {
  clearGoogleToken();
  if (isNativeApp()) {
    const { SocialLogin } = await import('@capgo/capacitor-social-login');
    await SocialLogin.logout({ provider: 'google' }).catch(() => undefined);
  }
  await signOut(auth);
}

/**
 * Elimina l'account: riautentica con Google (l'eliminazione lo richiede), cancella i voti sui collegamenti
 * degli esercizi, sessioni, misure, pasti e il documento utente su Firestore, poi l'utente di Firebase Auth e i dati locali.
 * Le regole Firestore devono consentire `delete` sul documento users/{uid}.
 */
export async function deleteAccount(password?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error(t('Nessun account connesso.'));
  await reauthenticate(user, password);
  const userRef = doc(db, 'users', user.uid);
  // voti sui collegamenti degli esercizi (exerciseLinks/{chiave}/votes/{uid}), elencati in linkVotes
  const voted = ((await getDoc(userRef)).get('linkVotes') as unknown[] | undefined) ?? [];
  const voteKeys = voted.filter((k): k is string => typeof k === 'string' && k.length > 0);
  for (let i = 0; i < voteKeys.length; i += 400) {
    const batch = writeBatch(db);
    voteKeys.slice(i, i + 400).forEach((k) => batch.delete(doc(db, 'exerciseLinks', k, 'votes', user.uid)));
    await batch.commit();
  }
  for (const name of ['sessions', 'measurements', 'meals']) {
    const snap = await getDocs(collection(userRef, name));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  await deleteDoc(userRef);
  await deleteUser(user);
  clearLocalData();
}

/** Rifà l'accesso prima di un'operazione delicata: con la password se c'è, altrimenti con Google. */
async function reauthenticate(user: User, password?: string) {
  if (password && hasPassword(user) && user.email) {
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
    return;
  }
  if (!hasGoogle(user)) throw Object.assign(new Error(t('Scrivi la password del tuo account.')), { code: 'auth/missing-password' });
  if (isNativeApp()) {
    const { idToken, accessToken } = await nativeGoogle([]);
    if (!idToken && !accessToken) throw new Error(t('Google non ha restituito le credenziali.'));
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken, accessToken));
  } else {
    await reauthenticateWithPopup(user, provider());
  }
}

/* ---------- accesso con email e password ---------- */

export const hasGoogle = (user: User) => user.providerData.some((p) => p.providerId === 'google.com');
export const hasPassword = (user: User) => user.providerData.some((p) => p.providerId === 'password');

/** Indirizzo a cui riportano i link delle email (verifica, nuova password): l'app stessa. */
function actionSettings() {
  if (typeof window === 'undefined' || EMULATOR || isNativeApp()) return undefined;
  return { url: window.location.origin + window.location.pathname };
}

/**
 * Registrazione: crea l'account, salva il nome (se c'è) e manda l'email di verifica.
 * `verificationSent` è falso se Firebase ha rifiutato l'invio (es. troppe richieste):
 * l'account esiste comunque e l'email si rimanda da Account e dati.
 */
export async function signUpWithEmail(email: string, password: string, name?: string): Promise<{ user: User; verificationSent: boolean }> {
  const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const displayName = name?.trim();
  if (displayName) await updateProfile(user, { displayName }).catch(() => undefined);
  const verificationSent = await sendEmailVerification(user, actionSettings()).then(
    () => true,
    (err) => {
      console.warn('[Ferro] email di verifica non inviata', err);
      return false;
    }
  );
  return { user, verificationSent };
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  return (await signInWithEmailAndPassword(auth, email.trim(), password)).user;
}

/** Email per scegliere una nuova password. Non dice se l'indirizzo esiste (protezione di Firebase). */
export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim(), actionSettings());
}

export async function resendVerification(): Promise<void> {
  if (auth.currentUser) await sendEmailVerification(auth.currentUser, actionSettings());
}

/** Aggiunge una password a un account entrato con Google: poi si entra anche con email e password. */
export async function addPassword(password: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error(t('Nessun account connesso.'));
  await linkWithCredential(user, EmailAuthProvider.credential(user.email, password));
  await user.reload();
}

/** Collega Google a un account con email e password: stessi dati, due modi per entrare. */
export async function linkGoogle(): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error(t('Nessun account connesso.'));
  if (isNativeApp()) {
    const { idToken, accessToken } = await nativeGoogle([]);
    if (!idToken && !accessToken) throw new Error(t('Google non ha restituito le credenziali.'));
    await linkWithCredential(user, GoogleAuthProvider.credential(idToken, accessToken));
  } else {
    await linkWithPopup(user, provider());
  }
  await user.reload();
}

/** Cancella tutto ciò che Ferro tiene su questo dispositivo (chiavi irontrack:*), tranne lo stato del conteggio anonimo: senza, lo stesso dispositivo verrebbe ricontato come nuovo. */
export function clearLocalData() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith('irontrack:') && !USAGE_KEYS.includes(k))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* archivio locale non disponibile */
  }
}

export function watchAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

/** Messaggio leggibile per gli errori di accesso più comuni */
export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code ?? '';
  if (code.includes('popup-closed') || code.includes('cancelled-popup')) return t('Accesso annullato.');
  if (code.includes('popup-blocked')) return t('Il browser ha bloccato il popup di Google. Consenti i popup per questo sito e riprova.');
  if (code.includes('unauthorized-domain')) return t('Questo dominio non è autorizzato in Firebase. Aggiungilo in Authentication > Impostazioni > Domini autorizzati.');
  if (code.includes('network')) return t('Nessuna connessione. Riprova quando sei online.');
  if (code.includes('email-already-in-use')) return t('Questo indirizzo ha già un account. Accedi; se lo usi con Google, entra con Google e aggiungi una password in Account e dati.');
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found') || code.includes('invalid-login-credentials')) return t('Email o password non corrette.');
  if (code.includes('invalid-email')) return t("L'indirizzo email non è valido.");
  if (code.includes('weak-password') || code.includes('password-does-not-meet-requirements')) return t('La password deve avere almeno 8 caratteri.');
  if (code.includes('missing-password')) return t('Scrivi la password del tuo account.');
  if (code.includes('too-many-requests')) return t('Troppi tentativi. Aspetta qualche minuto e riprova.');
  if (code.includes('credential-already-in-use') || code.includes('account-exists-with-different-credential')) return t('Questo account Google è già collegato a un altro account Ferro.');
  if (code.includes('provider-already-linked')) return t('Questo metodo di accesso è già collegato.');
  if (code.includes('requires-recent-login')) return t('Per sicurezza esci, rientra e riprova.');
  if (code.includes('operation-not-allowed')) return t("L'accesso con email non è ancora attivo. Riprova più tardi.");
  return err instanceof Error ? err.message : t('Accesso non riuscito.');
}
