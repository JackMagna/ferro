import { useEffect, type RefObject } from 'react';

/** Altezza minima di una tastiera (px): sotto è la barra degli indirizzi che va e viene. */
const KEYBOARD = 120;

/**
 * Su Android il tasto Indietro chiude la tastiera ma il campo resta attivo, con il numero scritto e non ancora salvato.
 * Quando la tastiera sparisce si esce dal campo, come toccando «Fine».
 */
export function useKeyboardClose(editing: boolean, input: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const view = window.visualViewport;
    if (!editing || !view) return;
    // con lo zoom delle dita l'altezza cambia senza tastiera
    const height = () => view.height * view.scale;
    let lowest = height();
    const onResize = () => {
      if (height() > lowest + KEYBOARD) input.current?.blur();
      else lowest = Math.min(lowest, height());
    };
    view.addEventListener('resize', onResize);
    return () => view.removeEventListener('resize', onResize);
  }, [editing, input]);
}
