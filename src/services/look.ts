import { Capacitor, registerPlugin } from '@capacitor/core';
import { watchBackground } from '../lib/theme';

/** Plugin nativo scritto in native/android (look/FerroLookPlugin.java), presente solo nell'app Android. */
interface FerroLookPlugin {
  setBackground(o: { color: string; dark: boolean }): Promise<void>;
  /** risponde quando la schermata di avvio è stata tolta */
  ready(): Promise<void>;
}
const plugin = registerPlugin<FerroLookPlugin>('FerroLook');

function available(): boolean {
  try {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FerroLook');
  } catch {
    return false;
  }
}

/** Il fondo del tema passa alla finestra di Android: al prossimo avvio non si vede un colore diverso. */
export function initLook() {
  if (!available()) return;
  holdAnimations();
  watchBackground((color, dark) => void plugin.setBackground({ color, dark }).catch(() => undefined));
}

/** Caratteri del tema: senza, il titolo cambiava riga subito dopo l'avvio. */
async function themeFonts() {
  const css = getComputedStyle(document.documentElement);
  const load = (weight: number, name: string) => document.fonts.load(`${weight} 1em ${css.getPropertyValue(name)}`);
  await Promise.all([load(400, '--font-sans'), load(600, '--font-sans'), load(700, '--font-display'), load(700, '--font-num'), load(700, '--font-live')]);
}
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let show: () => void = () => undefined;
/** Si risolve quando la prima schermata è davvero visibile (nel browser, subito): le animazioni d'ingresso partono da qui. */
export const shown = new Promise<void>((resolve) => { show = resolve; });

/** Finché c'è la schermata di avvio di Android le animazioni restano ferme al primo fotogramma, se no finirebbero dietro. */
function holdAnimations() {
  const root = document.documentElement;
  root.dataset.hold = '1';
  void shown.then(() => { delete root.dataset.hold; });
  setTimeout(show, 3200); // Android toglie comunque la schermata dopo 3 s
}

let done = false;
/** La prima schermata è pronta: Android toglie quella di avvio. */
export async function appReady() {
  if (done) return;
  done = true;
  if (available()) {
    await Promise.race([themeFonts().catch(() => undefined), wait(500)]);
    await plugin.ready().catch(() => undefined);
  }
  show();
}
