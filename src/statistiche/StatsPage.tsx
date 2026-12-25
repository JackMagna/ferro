import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { Logo } from '../components/layout/Logo';
import { EmailAuth } from '../components/onboarding/EmailAuth';
import { Button } from '../components/ui/Button';
import { Segmented } from '../components/ui/Segmented';
import { recordAuthResult } from '../lib/authProbe';
import {
  confronto, dispositivi, inizioMese, intervallo, leggiStatistiche, perVoce, serie, somma,
  type Contatore, type Misura, type Periodo, type Statistiche, type Versione
} from '../lib/statsView';
import { authErrorMessage, logout, signInWithGoogle, watchAuth } from '../services/firebase';
import { BarChart } from './BarChart';

/* Pagina privata del proprietario, solo in italiano: i testi non passano dalle traduzioni. */

const ACCOUNT_URL = 'https://console.firebase.google.com/project/gen-lang-client-0984682805/authentication/users';

const PERIODI: { value: Periodo; label: string }[] = [
  { value: '7', label: '7 giorni' },
  { value: '30', label: '30 giorni' },
  { value: '90', label: '90 giorni' },
  { value: '12m', label: '12 mesi' }
];
const MISURE: { value: Misura; label: string }[] = [
  { value: 'visite', label: 'Visite' },
  { value: 'scarichi', label: 'Click su Scarica' },
  { value: 'app', label: 'App' }
];
const PIATTAFORME: [string, string][] = [
  ['android-app', 'App Android'],
  ['ios-pwa', 'iPhone, app installata'],
  ['ios-web', 'iPhone, nel browser'],
  ['android-web', 'Android, dal sito'],
  ['desktop', 'Computer']
];
const PAGINE: [string, string][] = [
  ['it', 'Home in italiano'],
  ['en', 'Home in inglese'],
  ['es', 'Home in spagnolo'],
  ['fr', 'Home in francese'],
  ['de', 'Home in tedesco'],
  ['coach', 'Pagina per i coach'],
  ['scheda', 'Pagina della scheda'],
  ['novita', 'Novità']
];

const formato = new Intl.NumberFormat('it-IT', { useGrouping: true });
const num = (n: number) => formato.format(n);
const data = (giorno: string, opzioni: Intl.DateTimeFormatOptions) => {
  const d = new Date(`${giorno.length === 7 ? `${giorno}-01` : giorno}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? giorno : new Intl.DateTimeFormat('it-IT', { ...opzioni, timeZone: 'UTC' }).format(d);
};
const giornoIntero = (g: string) => data(g, { day: 'numeric', month: 'long', year: 'numeric' });
const breve = (id: string) => (id.length === 7 ? data(id, { month: 'short' }) : data(id, { day: 'numeric', month: 'short' }));
const intera = (id: string) => (id.length === 7 ? data(id, { month: 'long', year: 'numeric' }) : data(id, { weekday: 'long', day: 'numeric', month: 'long' }));

const UNITA: Record<Misura, (n: number) => string> = {
  visite: (n) => (n === 1 ? 'visita' : 'visite'),
  scarichi: () => 'click',
  app: (n) => (n === 1 ? 'dispositivo' : 'dispositivi')
};

/* ---------- accesso e dati ---------- */

export type Stato =
  | { tipo: 'caricamento' }
  | { tipo: 'fuori' }
  | { tipo: 'riservata' }
  | { tipo: 'senza-proprietario'; uid: string }
  | { tipo: 'errore'; messaggio: string }
  | { tipo: 'dati'; dati: Statistiche; aggiorno?: boolean; avviso?: string };

async function carica(user: User): Promise<Stato> {
  const chiedi = async (nuovo: boolean) =>
    fetch('/api/statistiche', { headers: { Authorization: `Bearer ${await user.getIdToken(nuovo)}` }, cache: 'no-store' });
  try {
    let res = await chiedi(false);
    if (res.status === 401) res = await chiedi(true);
    const corpo: unknown = await res.json().catch(() => null);
    if (res.status === 403) {
      const errore = (corpo as { errore?: string } | null)?.errore;
      if (errore === 'proprietario-non-impostato') return { tipo: 'senza-proprietario', uid: user.uid };
      if (errore === 'riservata') return { tipo: 'riservata' };
    }
    if (res.status === 401) return { tipo: 'errore', messaggio: 'Il server non ha riconosciuto l’accesso. Esci, rientra e riprova.' };
    const dati = res.ok ? leggiStatistiche(corpo) : null;
    return dati ? { tipo: 'dati', dati } : { tipo: 'errore', messaggio: `Il server ha risposto in modo inatteso (codice ${res.status}).` };
  } catch {
    return { tipo: 'errore', messaggio: 'Non riesco a raggiungere il server. Controlla la connessione.' };
  }
}

export function StatsPage() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [stato, setStato] = useState<Stato>({ tipo: 'caricamento' });
  const [giro, setGiro] = useState(0);

  useEffect(() => {
    return watchAuth((u) => {
      recordAuthResult(!!u);
      setUser(u);
      // cambiando account non deve restare a schermo nulla di quello di prima
      setStato({ tipo: u ? 'caricamento' : 'fuori' });
    });
  }, []);

  useEffect(() => {
    if (!user) return;
    let attuale = true;
    void carica(user).then((nuovo) => {
      if (!attuale) return;
      setStato((prima) => (nuovo.tipo === 'errore' && prima.tipo === 'dati' ? { tipo: 'dati', dati: prima.dati, avviso: nuovo.messaggio } : nuovo));
    });
    return () => { attuale = false; };
  }, [user, giro]);

  const aggiorna = useCallback(() => {
    // durante l'aggiornamento restano i numeri di prima, sbiaditi
    setStato((s) => (s.tipo === 'dati' ? { ...s, aggiorno: true, avviso: undefined } : { tipo: 'caricamento' }));
    setGiro((n) => n + 1);
  }, []);

  return <StatsView stato={stato} onAggiorna={aggiorna} onEsci={() => void logout()} />;
}

/* ---------- vista ---------- */

interface VistaProps { stato: Stato; onAggiorna: () => void; onEsci: () => void }

/** Vista senza accesso né rete: mostra lo stato che riceve. */
export function StatsView({ stato, onAggiorna, onEsci }: VistaProps) {
  return (
    <div className="pt-safe pb-safe mx-auto min-h-dvh w-full max-w-5xl">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-5 sm:px-6">
        <Logo className="h-10 w-10" />
        <div className="min-w-0 grow">
          <h1 className="font-display text-2xl font-bold leading-tight">Statistiche</h1>
          <p className="text-sm text-muted">{stato.tipo === 'dati' ? giornoIntero(stato.dati.oggi) : 'Pagina privata'}</p>
        </div>
        {stato.tipo === 'dati' && (
          <div className="flex gap-2">
            <Button disabled={stato.aggiorno} onClick={onAggiorna}>{stato.aggiorno ? 'Attendi…' : 'Aggiorna'}</Button>
            <Button variant="ghost" onClick={onEsci}>Esci dall’account</Button>
          </div>
        )}
      </header>
      <main className="px-4 py-5 sm:px-6">
        {stato.tipo === 'caricamento' && <p role="status" className="py-10 text-muted">Caricamento…</p>}
        {stato.tipo === 'fuori' && <Accesso />}
        {stato.tipo === 'riservata' && (
          <Messaggio titolo="Pagina riservata" azioni={<Button onClick={onEsci}>Esci</Button>}>
            <p>Questo account non può vedere le statistiche. Se ne hai un altro, esci ed entra con quello.</p>
          </Messaggio>
        )}
        {stato.tipo === 'senza-proprietario' && <SenzaProprietario uid={stato.uid} onRiprova={onAggiorna} onEsci={onEsci} />}
        {stato.tipo === 'errore' && (
          <Messaggio titolo="Statistiche non caricate" azioni={<><Button variant="primary" onClick={onAggiorna}>Riprova</Button><Button onClick={onEsci}>Esci</Button></>}>
            <p role="alert">{stato.messaggio}</p>
          </Messaggio>
        )}
        {stato.tipo === 'dati' && (
          <>
            {stato.avviso && <p role="alert" className="mb-4 text-[15px] text-stop">Aggiornamento non riuscito: vedi i numeri di prima. {stato.avviso}</p>}
            <div className={stato.aggiorno ? 'opacity-50' : ''} aria-busy={stato.aggiorno}><Contenuto dati={stato.dati} /></div>
          </>
        )}
      </main>
    </div>
  );
}

function Messaggio({ titolo, children, azioni }: { titolo: string; children: ReactNode; azioni?: ReactNode }) {
  return (
    <section className="card max-w-xl space-y-3 p-5">
      <h2 className="font-display text-xl font-semibold">{titolo}</h2>
      <div className="space-y-3 text-[15px] text-muted">{children}</div>
      {azioni && <div className="flex flex-wrap gap-2 pt-1">{azioni}</div>}
    </section>
  );
}

function Accesso() {
  const [email, setEmail] = useState(false);
  const [attendi, setAttendi] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);
  const google = async () => {
    setAttendi(true);
    setErrore(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setErrore(authErrorMessage(err));
    } finally {
      setAttendi(false);
    }
  };
  return (
    <div className="max-w-md space-y-3">
      <p className="text-[15px] text-muted">Entra con l’account che usi in Ferro. Solo il proprietario vede i numeri.</p>
      <Button block size="lg" variant="primary" disabled={attendi} onClick={() => void google()}>{attendi ? 'Accesso in corso…' : 'Accedi con Google'}</Button>
      {errore && <p role="alert" className="text-sm text-stop">{errore}</p>}
      {email
        ? <EmailAuth onDone={() => undefined} onCancel={() => setEmail(false)} />
        : <Button block size="lg" onClick={() => setEmail(true)}>Usa email e password</Button>}
    </div>
  );
}

function SenzaProprietario({ uid, onRiprova, onEsci }: { uid: string; onRiprova: () => void; onEsci: () => void }) {
  const [esito, setEsito] = useState('');
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(uid);
      setEsito('Codice copiato.');
    } catch {
      setEsito('Copia non riuscita: tieni premuto sul codice per selezionarlo.');
    }
  };
  return (
    <Messaggio titolo="Manca un ultimo passo" azioni={<><Button onClick={onRiprova}>Riprova</Button><Button variant="ghost" onClick={onEsci}>Esci</Button></>}>
      <p>Il sito non sa ancora di chi è questa pagina. Questo è il codice del tuo account:</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 grow select-all break-all rounded-xl border border-line bg-ink px-3 py-2.5 font-mono text-chalk">{uid}</code>
        <Button variant="primary" onClick={() => void copia()}>Copia</Button>
      </div>
      <p role="status" className="empty:hidden">{esito}</p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Su Vercel apri il progetto, poi Settings → Environment Variables.</li>
        <li>Aggiungi <code className="break-all font-mono text-chalk">STATS_OWNER_UID</code> con questo codice come valore.</li>
        <li>Ripubblica il sito (Deployments → Redeploy) e torna qui.</li>
      </ol>
    </Messaggio>
  );
}

function Contenuto({ dati }: { dati: Statistiche }) {
  const acceso = dati.contatore === 'ok';
  return (
    <div className="space-y-4">
      {!acceso && <Spento contatore={dati.contatore} />}
      {acceso && !dati.giorni.length && (
        <Messaggio titolo="Nessun dato ancora">
          <p>Il contatore è attivo ma non ha ancora registrato nulla. I numeri compaiono qui dalla prima visita al sito o dalla prima apertura dell’app.</p>
        </Messaggio>
      )}
      {acceso && dati.giorni.length > 0 && <Numeri dati={dati} />}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Github versioni={dati.github} />
        <ComeLeggere />
      </div>
    </div>
  );
}

function Spento({ contatore }: { contatore: Contatore }) {
  return contatore === 'non-configurato' ? (
    <Messaggio titolo="I conteggi non sono attivi">
      <p>Visite, click e uso dell’app non vengono registrati: manca l’archivio dei contatori. Su Vercel collega Upstash Redis al progetto (piano gratuito) e ripubblica il sito.</p>
      <p>I download da GitHub qui sotto funzionano lo stesso.</p>
    </Messaggio>
  ) : (
    <Messaggio titolo="Conteggi non disponibili">
      <p>L’archivio dei contatori non risponde, quindi visite, click e uso dell’app non si possono leggere adesso. Riprova tra qualche minuto con Aggiorna.</p>
    </Messaggio>
  );
}

function Numeri({ dati }: { dati: Statistiche }) {
  const [periodo, setPeriodo] = useState<Periodo>('30');
  const [misura, setMisura] = useState<Misura>('visite');
  const disp = dispositivi(dati);
  const primo = dati.giorni[0].giorno;
  const { da } = intervallo(periodo, dati.oggi);

  return (
    <>
      <Segmented label="Periodo" options={PERIODI} value={periodo} onChange={setPeriodo} className="w-fit max-w-full border border-line" />
      {primo > da && <p className="text-sm text-muted">I conteggi partono dal {giornoIntero(primo)}.</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <Totale titolo="Click su Scarica" periodo={periodo} {...confronto(dati, periodo, 'scarichi')} />
        <section className="card p-4">
          <h2 className="text-[15px] font-semibold">Dispositivi che aprono l’app</h2>
          <dl className="mt-1 flex justify-between gap-3">
            {([['oggi', disp.oggi], ['questa settimana', disp.settimana], ['questo mese', disp.mese]] as const).map(([nome, n]) => (
              <div key={nome} className="flex flex-col-reverse justify-end">
                <dt className="text-sm text-muted">{nome}</dt>
                <dd className="font-sans text-4xl font-semibold leading-tight">{num(n)}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-1 text-sm text-muted">Dispositivi diversi, qualunque periodo scegli sopra.</p>
        </section>
        <Totale titolo="Visite al sito" periodo={periodo} {...confronto(dati, periodo, 'visite')} />
      </div>

      <Andamento dati={dati} periodo={periodo} misura={misura} onMisura={setMisura} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PerTipo dati={dati} />
        <PerPagina dati={dati} periodo={periodo} />
      </div>
    </>
  );
}

const DURATA: Record<Periodo, string> = { '7': '7 giorni', '30': '30 giorni', '90': '90 giorni', '12m': '12 mesi' };

function Totale({ titolo, periodo, ora, prima }: { titolo: string; periodo: Periodo; ora: number; prima: number | null }) {
  const diff = prima === null ? 0 : ora - prima;
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">{titolo}</h2>
      <p className="mt-1 text-4xl font-semibold leading-tight">{num(ora)}</p>
      <p className="text-sm text-muted">{periodo === '12m' ? 'ultimi 12 mesi, compreso quello in corso' : `ultimi ${DURATA[periodo]}, oggi compreso`}</p>
      {prima !== null && (
        <p className="mt-1 text-sm text-muted">
          {diff === 0 ? `Come nei ${DURATA[periodo]} prima` : `${num(Math.abs(diff))} in ${diff > 0 ? 'più' : 'meno'} rispetto ai ${DURATA[periodo]} prima (${num(prima)})`}
        </p>
      )}
    </section>
  );
}

function Andamento({ dati, periodo, misura, onMisura }: { dati: Statistiche; periodo: Periodo; misura: Misura; onMisura: (m: Misura) => void }) {
  const punti = serie(dati, periodo, misura);
  const ogni = periodo === '12m' ? 'mese' : 'giorno';
  const titolo = { visite: `Visite al sito per ${ogni}`, scarichi: `Click su Scarica per ${ogni}`, app: `Dispositivi che hanno aperto l’app, per ${ogni}` }[misura];
  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">{titolo}</h2>
        <Segmented label="Cosa mostrare nel grafico" options={MISURE} value={misura} onChange={onMisura} className="max-w-full border border-line" />
      </div>
      <div className="mt-4"><BarChart punti={punti} breve={breve} intera={intera} titolo={titolo} unita={UNITA[misura]} /></div>
      <details className="mt-3 text-[15px]">
        <summary className="flex min-h-11 cursor-pointer items-center text-muted underline">Vedi i numeri in tabella</summary>
        <div className="max-h-80 overflow-y-auto" tabIndex={0} role="region" aria-label={`Tabella: ${titolo}`}>
          <table className="w-full">
            <thead className="sticky top-0 bg-panel text-sm text-muted">
              <tr><th scope="col" className="py-2 text-left font-medium">{ogni === 'mese' ? 'Mese' : 'Giorno'}</th><th scope="col" className="py-2 pr-3 text-right font-medium">{MISURE.find((m) => m.value === misura)!.label}</th></tr>
            </thead>
            <tbody>
              {[...punti].reverse().map((p) => (
                <tr key={p.id} className="border-t border-line">
                  <th scope="row" className="py-2 text-left font-normal">{intera(p.id)}</th>
                  <td className="py-2 pr-3 text-right tabular-nums">{num(p.valore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function PerTipo({ dati }: { dati: Statistiche }) {
  const mese = perVoce(dati.giorni, { da: inizioMese(dati.oggi), a: dati.oggi }, (g) => g.app.m);
  const nuovi = somma(perVoce(dati.giorni, { da: inizioMese(dati.oggi), a: dati.oggi }, (g) => g.app.n));
  const massimo = Math.max(1, ...Object.values(mese));
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">Dispositivi per tipo</h2>
      <p className="text-sm text-muted">Questo mese ({data(dati.oggi, { month: 'long' })}): {num(somma(mese))} in tutto, di cui {num(nuovi)} alla prima apertura di sempre.</p>
      <ul className="mt-3 space-y-3">
        {PIATTAFORME.map(([id, nome]) => {
          const n = mese[id] ?? 0;
          return (
            <li key={id}>
              <div className="flex justify-between gap-3 text-[15px]"><span>{nome}</span><span className="font-semibold tabular-nums">{num(n)}</span></div>
              <div className="mt-1 h-2" aria-hidden="true">
                {n > 0 && <div className="h-full min-w-1 rounded-r-[4px] bg-(--color-plate-text)" style={{ width: `${(n / massimo) * 100}%` }} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PerPagina({ dati, periodo }: { dati: Statistiche; periodo: Periodo }) {
  const dove = intervallo(periodo, dati.oggi);
  const visite = perVoce(dati.giorni, dove, (g) => g.visite);
  const click = perVoce(dati.giorni, dove, (g) => g.scarichi);
  const righe = PAGINE.map(([id, nome]) => ({ id, nome, v: visite[id] ?? 0, c: click[id] ?? 0 })).sort((a, b) => b.v - a.v || b.c - a.c);
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">Pagine del sito</h2>
      <p className="text-sm text-muted">Ultimi {DURATA[periodo]}.</p>
      <table className="mt-2 w-full text-[15px]">
        <thead className="text-sm text-muted">
          <tr>
            <th scope="col" className="py-2 text-left font-medium">Pagina</th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">Visite</th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">Click su Scarica</th>
          </tr>
        </thead>
        <tbody>
          {righe.map((r) => (
            <tr key={r.id} className="border-t border-line">
              <th scope="row" className="py-2 text-left font-normal">{r.nome}</th>
              <td className="py-2 pl-3 text-right tabular-nums">{num(r.v)}</td>
              <td className="py-2 pl-3 text-right tabular-nums">{num(r.c)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const PRIME = 6;

function Github({ versioni }: { versioni: Versione[] | null }) {
  const [tutte, setTutte] = useState(false);
  if (!versioni) {
    return (
      <Messaggio titolo="Download da GitHub">
        <p>GitHub non risponde in questo momento. Riprova più tardi con Aggiorna.</p>
      </Messaggio>
    );
  }
  const visibili = tutte ? versioni : versioni.slice(0, PRIME);
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">Download da GitHub</h2>
      <p className="mt-1 text-4xl font-semibold leading-tight">{num(versioni.reduce((tot, v) => tot + v.scaricati, 0))}</p>
      <p className="text-sm text-muted">File scaricati da sempre, tutte le versioni. Comprendono aggiornamenti, prove e robot: non sono persone.</p>
      {versioni.length > 0 && (
        <table className="mt-2 w-full text-[15px]">
          <thead className="text-sm text-muted">
            <tr>
              <th scope="col" className="py-2 text-left font-medium">Versione</th>
              <th scope="col" className="py-2 pl-3 text-left font-medium">Uscita</th>
              <th scope="col" className="py-2 pl-3 text-right font-medium">Download</th>
            </tr>
          </thead>
          <tbody>
            {visibili.map((v) => (
              <tr key={v.versione} className="border-t border-line">
                <th scope="row" className="break-all py-2 text-left font-normal">{v.versione}</th>
                <td className="py-2 pl-3 text-muted">{data(v.data.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                <td className="py-2 pl-3 text-right tabular-nums">{num(v.scaricati)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {versioni.length > PRIME && <Button className="mt-3" onClick={() => setTutte(!tutte)}>{tutte ? 'Mostra meno' : `Mostra tutte (${versioni.length})`}</Button>}
    </section>
  );
}

function ComeLeggere() {
  const link = 'inline-flex min-h-11 items-center font-semibold text-chalk underline';
  return (
    <section className="card p-4">
      <h2 className="text-[15px] font-semibold">Come leggere i numeri</h2>
      <div className="mt-2 space-y-2 text-[15px] text-muted">
        <p>Si contano dispositivi, non persone: chi usa telefono e computer vale 2, chi cancella i dati del browser viene ricontato. Vale anche chi apre l’app e non entra; chi ha spento il conteggio non compare.</p>
        <p>L’app Android conta solo dalla versione che contiene questa funzione. Il giorno di oggi è ancora in corso.</p>
        <p>Uno 0 può anche voler dire che quel giorno il contatore era fermo.</p>
      </div>
      <ul className="mt-2 text-[15px]">
        <li><a className={link} href={ACCOUNT_URL} target="_blank" rel="noopener">Account registrati (Firebase)</a></li>
      </ul>
    </section>
  );
}
