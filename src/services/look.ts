import { Capacitor, registerPlugin } from '@capacitor/core';
import { watchBackground } from '../lib/theme';

/** Plugin nativo scritto in native/android (look/FerroLookPlugin.java), presente solo nell'app Android. */
interface FerroLookPlugin {
  setBackground(o: { color: string; dark: boolean }): Promise<void>;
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
  watchBackground((color, dark) => void plugin.setBackground({ color, dark }).catch(() => undefined));
}

let done = false;
/** La prima schermata è pronta: Android toglie quella di avvio. */
export function appReady() {
  if (done) return;
  done = true;
  if (available()) void plugin.ready().catch(() => undefined);
}
