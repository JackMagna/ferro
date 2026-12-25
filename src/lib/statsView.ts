/**
 * Calcoli della pagina privata delle statistiche (statistiche.html): dai contatori per giorno di
 * GET /api/statistiche ai numeri da mostrare. Tutte le date sono testi AAAA-MM-GG, nel fuso del server (Europe/Rome).
 */
export type Contatore = 'ok' | 'non-configurato' | 'errore';
export type Conteggi = Record<string, number>;
export interface Giorno {
  giorno: string;
  visite: Conteggi;
  scarichi: Conteggi;
  /** g = aperture del giorno, s = prime della settimana, m = prime del mese, n = prime di sempre (una per dispositivo) */
  app: { g: Conteggi; s: Conteggi; m: Conteggi; n: Conteggi };
}
export interface Versione { versione: string; data: string; scaricati: number }
export interface Statistiche { oggi: string; contatore: Contatore; giorni: Giorno[]; github: Versione[] | null }

export type Periodo = '7' | '30' | '90' | '12m';
export type Misura = 'visite' | 'scarichi' | 'app';
export interface Intervallo { da: string; a: string }
export interface Punto { id: string; valore: number }

/* ---------- lettura della risposta ---------- */

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const oggetto = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
function conteggi(v: unknown): Conteggi {
  const out: Conteggi = {};
  for (const [k, n] of Object.entries(oggetto(v))) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[k] = n;
  return out;
}

/** Controlla la risposta dell'API; null se non è quella attesa (per esempio una pagina HTML o un errore). */
export function leggiStatistiche(raw: unknown): Statistiche | null {
  const r = oggetto(raw);
  if (typeof r.oggi !== 'string' || !DATA.test(r.oggi) || !Array.isArray(r.giorni)) return null;
  const giorni = r.giorni
    .map((g) => {
      const o = oggetto(g);
      const app = oggetto(o.app);
      return {
        giorno: String(o.giorno),
        visite: conteggi(o.visite),
        scarichi: conteggi(o.scarichi),
        app: { g: conteggi(app.g), s: conteggi(app.s), m: conteggi(app.m), n: conteggi(app.n) }
      };
    })
    .filter((g) => DATA.test(g.giorno))
    .sort((a, b) => a.giorno.localeCompare(b.giorno));
  const github = Array.isArray(r.github)
    ? r.github.map((v) => {
        const o = oggetto(v);
        return { versione: String(o.versione ?? ''), data: String(o.data ?? ''), scaricati: typeof o.scaricati === 'number' ? o.scaricati : 0 };
      })
    : null;
  return { oggi: r.oggi, contatore: r.contatore === 'ok' || r.contatore === 'non-configurato' ? r.contatore : 'errore', giorni, github };
}

/* ---------- date ---------- */

export function piuGiorni(giorno: string, n: number): string {
  const d = new Date(`${giorno}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Primo giorno del mese spostato di n mesi. */
export function inizioMese(giorno: string, n = 0): string {
  return new Date(Date.UTC(Number(giorno.slice(0, 4)), Number(giorno.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
}
export function lunedi(giorno: string): string {
  return piuGiorni(giorno, -((new Date(`${giorno}T00:00:00Z`).getUTCDay() + 6) % 7));
}

/** Periodo scelto, oggi compreso; «12 mesi» sono il mese in corso e gli 11 prima. */
export function intervallo(periodo: Periodo, oggi: string): Intervallo {
  return { da: periodo === '12m' ? inizioMese(oggi, -11) : piuGiorni(oggi, 1 - Number(periodo)), a: oggi };
}
/** Periodo di uguale durata subito prima di quello scelto. */
export function intervalloPrima(periodo: Periodo, oggi: string): Intervallo {
  const { da } = intervallo(periodo, oggi);
  return { da: periodo === '12m' ? inizioMese(da, -12) : piuGiorni(da, -Number(periodo)), a: piuGiorni(da, -1) };
}

/* ---------- somme ---------- */

export const somma = (c: Conteggi): number => Object.values(c).reduce((tot, n) => tot + n, 0);
const dentro = (giorni: Giorno[], { da, a }: Intervallo) => giorni.filter((g) => g.giorno >= da && g.giorno <= a);

/** Somma per voce (pagina o tipo di dispositivo) nei giorni dell'intervallo. */
export function perVoce(giorni: Giorno[], dove: Intervallo, scegli: (g: Giorno) => Conteggi): Conteggi {
  const out: Conteggi = {};
  for (const g of dentro(giorni, dove)) for (const [k, n] of Object.entries(scegli(g))) out[k] = (out[k] ?? 0) + n;
  return out;
}
const totale = (giorni: Giorno[], dove: Intervallo, scegli: (g: Giorno) => Conteggi) => somma(perVoce(giorni, dove, scegli));

/** Dispositivi diversi oggi, da lunedì e dal primo del mese. Non si sommano le aperture: lo stesso telefono conterebbe più volte. */
export function dispositivi(s: Statistiche) {
  return {
    oggi: totale(s.giorni, { da: s.oggi, a: s.oggi }, (g) => g.app.g),
    settimana: totale(s.giorni, { da: lunedi(s.oggi), a: s.oggi }, (g) => g.app.s),
    mese: totale(s.giorni, { da: inizioMese(s.oggi), a: s.oggi }, (g) => g.app.m)
  };
}

/** Totale del periodo e, solo se i conteggi coprono tutto il periodo precedente, il totale di prima. */
export function confronto(s: Statistiche, periodo: Periodo, misura: 'visite' | 'scarichi'): { ora: number; prima: number | null } {
  const prima = intervalloPrima(periodo, s.oggi);
  const coperto = s.giorni.length > 0 && s.giorni[0].giorno <= prima.da;
  const scegli = (g: Giorno) => g[misura];
  return { ora: totale(s.giorni, intervallo(periodo, s.oggi), scegli), prima: coperto ? totale(s.giorni, prima, scegli) : null };
}

/**
 * Barre del grafico: una per giorno, o una per mese con «12 mesi». I giorni vuoti valgono 0,
 * ma prima del primo giorno con dati non c'è nulla (il contatore non esisteva ancora).
 * Per l'app, nei mesi si contano i dispositivi diversi del mese e non le aperture.
 */
export function serie(s: Statistiche, periodo: Periodo, misura: Misura): Punto[] {
  const primo = s.giorni[0]?.giorno;
  if (!primo) return [];
  const { da, a } = intervallo(periodo, s.oggi);
  const mesi = periodo === '12m';
  const scegli = (g: Giorno) => (misura === 'app' ? (mesi ? g.app.m : g.app.g) : g[misura]);
  const valori = new Map<string, number>();
  for (const g of dentro(s.giorni, { da, a })) {
    const id = mesi ? g.giorno.slice(0, 7) : g.giorno;
    valori.set(id, (valori.get(id) ?? 0) + somma(scegli(g)));
  }
  const out: Punto[] = [];
  for (let d = primo > da ? primo : da; d <= a; d = mesi ? inizioMese(d, 1) : piuGiorni(d, 1)) {
    const id = mesi ? d.slice(0, 7) : d;
    out.push({ id, valore: valori.get(id) ?? 0 });
  }
  return out;
}

/** Tacche dell'asse: da 0 a un numero tondo che contiene il massimo, sempre interi. */
export function tacche(massimo: number, quante = 4): number[] {
  const grezzo = Math.max(1, massimo) / quante;
  const base = 10 ** Math.floor(Math.log10(grezzo));
  const passo = Math.max(1, [1, 2, 5, 10].map((m) => m * base).find((p) => p >= grezzo)!);
  const out = [0];
  while (out[out.length - 1] < massimo || out.length < 2) out.push(out[out.length - 1] + passo);
  return out;
}
