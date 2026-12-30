import { _android as android, expect, type AndroidDevice, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { TestUser } from '../e2e/emulator';

/** Telefono o emulatore Android per i test: installa l'APK di prova, apre l'app e ne prende la pagina web (WebView). */
export const PKG = 'it.irontrack.app.test';
const APK = 'android/app/build/outputs/apk/debug/app-debug.apk';
const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk');
const ADB = join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');

export const adb = (...args: string[]) => execFileSync(ADB, args, { encoding: 'utf8' });

export async function connectDevice(): Promise<AndroidDevice> {
  if (!existsSync(APK)) throw new Error('APK di prova mancante: lancia prima `node scripts/android-e2e-build.mjs`.');
  const [device] = await android.devices();
  if (!device) throw new Error('Nessun dispositivo Android: collega il telefono con il debug USB attivo, oppure avvia un emulatore.');
  // l'app sul telefono raggiunge gli emulatori Firebase del PC come se fossero sul telefono
  for (const port of [9099, 8080]) adb('-s', device.serial(), 'reverse', `tcp:${port}`, `tcp:${port}`);
  adb('-s', device.serial(), 'install', '-r', '-g', APK);
  return device;
}

/** Riapre l'app da zero (dati cancellati) e restituisce la pagina della WebView. */
export async function launchFresh(device: AndroidDevice): Promise<Page> {
  await device.shell(`pm clear ${PKG}`);
  // pm clear toglie anche i permessi: notifiche (Android 13+) e fotocamera si concedono in anticipo,
  // così il test non si ferma sulla richiesta del sistema
  for (const p of ['POST_NOTIFICATIONS', 'CAMERA']) await device.shell(`pm grant ${PKG} android.permission.${p}`).catch(() => undefined);
  return relaunch(device);
}

/** Accesso Google nell'app: nella build di prova è un token finto per l'emulatore, l'utente lo sceglie il test. */
export async function loginAs(page: Page, user: TestUser) {
  await page.evaluate((u) => localStorage.setItem('irontrack:test-google-user', JSON.stringify(u)), user);
  await page.getByRole('button', { name: 'Accedi con Google' }).first().click();
  await expect(page.getByRole('button', { name: 'Account e impostazioni' })).toContainText(user.name.split(' ')[0]);
}

/** Notifiche attive dell'app (testo grezzo di dumpsys). */
export const notifications = () => adb('shell', 'dumpsys', 'notification', '--noredact').split('NotificationRecord').filter((r) => r.includes(`pkg=${PKG}`));

/** Finestra che riceve i tasti (app, tastiera, avviso del sistema). */
export const focusedWindow = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/g)?.join(' ') ?? '';

/**
 * Tocca un pulsante della notifica di Ferro, come farebbe chi si allena: apre la tendina e, se la notifica è chiusa,
 * la allarga con la freccia. Sull'emulatore la tendina a volte non si apre al primo colpo: si riprova.
 */
export async function tapNotice(device: AndroidDevice, label: string) {
  for (let attempt = 1; ; attempt++) {
    await device.shell('cmd statusbar expand-notifications');
    await new Promise((r) => setTimeout(r, 1500));
    const tapped = await device.tap({ text: label }, { timeout: 3000 }).then(() => true, () => false);
    if (tapped) break;
    try {
      // La freccia è sulla riga del titolo, a destra; anche le altre notifiche ne hanno una, quindi si parte dal titolo.
      // Il testo va descritto per intero: Android confronta tutta la riga, non un pezzo.
      const { bounds } = await device.info({ res: 'android:id/title', text: /.*(serie \d+ di|fatto).*/ });
      const width = Number(String(await device.shell('wm size')).match(/(\d+)x\d+\s*$/)?.[1] ?? 1080);
      await device.input.tap({ x: Math.round(width * 0.893), y: Math.round(bounds.y + bounds.height / 2) });
      await device.tap({ text: label }, { timeout: 5000 });
      break;
    } catch (e) {
      if (attempt === 3) throw e;
      await device.shell('cmd statusbar collapse');
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  await device.shell('cmd statusbar collapse');
  await new Promise((r) => setTimeout(r, 800));
}

/** Apre l'app tenendo i dati. A volte Playwright non vede la WebView di un avvio: si riprova una volta da capo. */
export async function relaunch(device: AndroidDevice): Promise<Page> {
  // la WebView dell'avvio precedente resta in elenco per un attimo: agganciarla darebbe una pagina già chiusa
  await expect.poll(() => device.webViews().filter((w) => w.pkg() === PKG).length, { timeout: 15_000 }).toBe(0);
  const open = async (timeout: number) => {
    await device.shell(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
    return device.webView({ pkg: PKG }, { timeout });
  };
  const webview = await open(15_000).catch(async () => {
    await device.shell(`am force-stop ${PKG}`);
    return open(30_000);
  });
  const page = await webview.page();
  await page.waitForLoadState('domcontentloaded');
  return page;
}

/**
 * Aspetta che i tasti vadano a Ferro. Sull'emulatore appena acceso «Pixel Launcher isn't responding» copre l'app: si chiude
 * solo l'avviso delle app di sistema di Google. Un avviso su Ferro resta lì e fa fallire il test.
 */
export async function waitForFocus(device: AndroidDevice) {
  await expect.poll(async () => {
    const now = focusedWindow();
    if (now.includes('Application Not Responding: com.google.')) await device.tap({ text: 'Close app' }, { timeout: 3000 }).catch(() => undefined);
    return now;
  }, { timeout: 30_000 }).toContain(PKG);
}
