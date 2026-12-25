import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { tacche, type Punto } from '../lib/statsView';

const ALTO = 200;
const SOPRA = 8;
const SOTTO = 24;
const numero = new Intl.NumberFormat('it-IT', { useGrouping: true });

interface Props {
  punti: Punto[];
  /** etichetta breve per l'asse e nome intero per la lettura di un punto */
  breve: (id: string) => string;
  intera: (id: string) => string;
  titolo: string;
  unita: (n: number) => string;
}

/** Barre con lettura al passaggio, al tocco (anche trascinando) e con le frecce della tastiera. */
export function BarChart({ punti, breve, intera, titolo, unita }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [largo, setLargo] = useState(0);
  const [scelto, setScelto] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const misura = () => setLargo(el.clientWidth);
    misura();
    const ro = new ResizeObserver(misura);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const assi = tacche(Math.max(0, ...punti.map((p) => p.valore)));
  const cima = assi[assi.length - 1];
  const sinistra = 10 + numero.format(cima).length * 8;
  const passo = Math.max(0, largo - sinistra) / Math.max(1, punti.length);
  const barra = Math.min(24, Math.max(1.5, passo - Math.min(8, Math.max(1, passo * 0.3))));
  const y = (v: number) => SOPRA + (ALTO - SOPRA - SOTTO) * (1 - v / cima);
  const centro = (i: number) => sinistra + passo * (i + 0.5);
  // un'etichetta ogni circa 56 px, contate da oggi all'indietro
  const ogni = Math.max(1, Math.ceil(56 / Math.max(1, passo)));

  const attivo = punti.findIndex((p) => p.id === scelto);
  const punta = (e: PointerEvent<HTMLDivElement>) => {
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left - sinistra;
    const i = Math.min(punti.length - 1, Math.max(0, Math.floor(x / passo)));
    if (punti[i]) setScelto(punti[i].id);
  };
  const tasti = (e: KeyboardEvent) => {
    const ultimo = punti.length - 1;
    const da = attivo < 0 ? ultimo + 1 : attivo;
    const a = { ArrowLeft: Math.max(0, da - 1), ArrowRight: Math.min(ultimo, da + 1), Home: 0, End: ultimo }[e.key];
    if (e.key === 'Escape') setScelto(null);
    if (a === undefined) return;
    e.preventDefault();
    setScelto(punti[a].id);
  };

  return (
    <div
      ref={box}
      role="group"
      tabIndex={0}
      aria-label={`${titolo}. Usa le frecce sinistra e destra per leggere un valore alla volta; gli stessi numeri sono nella tabella sotto.`}
      className="relative touch-pan-y select-none rounded-lg"
      style={{ height: ALTO }}
      onPointerDown={punta}
      onPointerMove={punta}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') setScelto(null); }}
      onKeyDown={tasti}
      onBlur={() => setScelto(null)}
    >
      {largo > 0 && (
        <svg width={largo} height={ALTO} aria-hidden="true" className="block">
          {assi.map((v) => (
            <g key={v}>
              <line x1={sinistra} x2={largo} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} shapeRendering="crispEdges" />
              <text x={sinistra - 8} y={y(v)} dy="0.35em" textAnchor="end" className="num fill-muted text-xs">{numero.format(v)}</text>
            </g>
          ))}
          {punti.map((p, i) => {
            const alta = y(0) - y(p.valore);
            const r = Math.min(4, barra / 2, alta);
            const x = centro(i) - barra / 2;
            return (
              <g key={p.id}>
                {p.valore > 0 && (
                  <path
                    d={`M${x},${y(0)}v${-(alta - r)}q0,${-r} ${r},${-r}h${barra - 2 * r}q${r},0 ${r},${r}v${alta - r}z`}
                    fill="var(--color-plate-text)"
                    opacity={attivo < 0 || attivo === i ? 1 : 0.45}
                  />
                )}
                {(punti.length - 1 - i) % ogni === 0 && centro(i) - 22 > 0 && (
                  <text x={Math.min(centro(i), largo - 20)} y={ALTO - 6} textAnchor="middle" className="fill-muted text-xs">{breve(p.id)}</text>
                )}
              </g>
            );
          })}
          {attivo >= 0 && <line x1={centro(attivo)} x2={centro(attivo)} y1={y(0)} y2={y(0) + 5} stroke="var(--color-chalk)" strokeWidth={2} />}
        </svg>
      )}
      {attivo >= 0 && (
        <div
          className="pointer-events-none absolute top-0 z-10 w-44 rounded-lg border border-line bg-raised px-3 py-2 text-sm shadow-xl"
          // dal lato opposto al dito, così non copre la barra scelta
          style={centro(attivo) > largo / 2 ? { right: largo - centro(attivo) + 16 } : { left: centro(attivo) + 16 }}
        >
          <p className="font-semibold">{numero.format(punti[attivo].valore)} {unita(punti[attivo].valore)}</p>
          <p className="text-muted">{intera(punti[attivo].id)}</p>
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {attivo >= 0 && `${intera(punti[attivo].id)}: ${numero.format(punti[attivo].valore)} ${unita(punti[attivo].valore)}`}
      </p>
    </div>
  );
}
