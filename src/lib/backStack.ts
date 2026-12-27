/** Pannelli aperti, dal primo all'ultimo: il tasto Indietro di Android chiude quello in cima. */
const open: (() => void)[] = [];

/** Aggiunge un pannello; restituisce la funzione per toglierlo quando si chiude. */
export function pushBack(close: () => void): () => void {
  open.push(close);
  return () => {
    const i = open.lastIndexOf(close);
    if (i >= 0) open.splice(i, 1);
  };
}

/** Chiude il pannello in cima; `false` se non ce ne sono. */
export function closeTop(): boolean {
  const close = open.at(-1);
  close?.();
  return !!close;
}
