import { useRef, useState } from 'react';

interface Props {
  text: string;
  /** valore dietro il testo: se sale le cifre arrivano dal basso, se scende dall'alto */
  value: number;
  /** mentre si conta le cifre cambiano sul posto, senza scorrere */
  still?: boolean;
  className?: string;
}

/**
 * Cifre che scorrono: si muovono solo quelle cambiate, le altre restano ferme.
 * Il posto si conta da destra, così passando da 99 a 100 le unità restano le unità.
 */
export function RollingText({ text, value, still = false, className = '' }: Props) {
  // il verso resta quello dell'ultimo cambio: un nuovo disegno con lo stesso valore non deve far ripartire niente
  const last = useRef({ value, dir: '' });
  if (last.current.value !== value) last.current = { value, dir: value > last.current.value ? 'roll-up' : 'roll-down' };
  const chars = [...text];
  return (
    <span className={`whitespace-pre ${className}`}>
      {chars.map((c, i) => (
        <Digit key={`${chars.length - i}${c}`} char={c} dir={still ? '' : last.current.dir} />
      ))}
    </span>
  );
}

/** Una cifra: il verso è quello di quando è comparsa, così un cambio successivo non la rianima. */
function Digit({ char, dir }: { char: string; dir: string }) {
  const [entrance] = useState(dir);
  return <span className={`inline-block ${entrance}`}>{char}</span>;
}
