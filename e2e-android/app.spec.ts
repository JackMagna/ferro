import { test, expect, type AndroidDevice } from '@playwright/test';
import { MARIO, LUCIA, authUsers, listDocs, resetEmulators, setBooleans, uidOf } from '../e2e/emulator';
import { focusedWindow, PKG, adb, connectDevice, launchFresh, loginAs, notifications, relaunch, tapNotice } from './device';

let device: AndroidDevice;
/** La notifica conta tre serie fatte. */
const done3Notice = () => /· 3 di \d+ serie/.test(notifications().join('\n'));

test.beforeAll(async () => {
  device = await connectDevice();
  // primo avvio dopo l'installazione (con l'emulatore appena acceso Android può ricreare l'activity): a vuoto
  await launchFresh(device);
  await new Promise((r) => setTimeout(r, 5000));
  await device.shell(`am force-stop ${PKG}`);
});
test.afterAll(async () => {
  await device?.shell(`am force-stop ${PKG}`);
  await device?.close();
});
test.beforeEach(async () => {
  await resetEmulators();
});

test.describe('App Android', () => {
  test('accesso con Google (nativo) e allenamento salvato nel cloud', async () => {
    const page = await launchFresh(device);
    await loginAs(page, MARIO);
    expect((await authUsers()).map((u) => u.email)).toEqual([MARIO.email]);

    await page.getByRole('button', { name: 'Completa serie 1' }).click();
    await page.getByRole('button', { name: 'Concludi' }).click();
    await page.getByRole('button', { name: 'Salva allenamento' }).click();
    const uid = await uidOf(MARIO);
    await expect.poll(async () => (await listDocs(`users/${uid}/sessions`)).length).toBe(1);
  });

  test('tasto Indietro: chiude il pannello, torna ad Allenamento, poi mette l\'app in secondo piano', async () => {
    const page = await launchFresh(device);
    await page.getByText('Usa senza account').click();
    await page.getByRole('button', { name: 'Account e impostazioni' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // il tasto va alla finestra attiva: se davanti c'è un avviso del sistema (emulatore lento), qui si legge quale
    await expect.poll(focusedWindow).toContain(PKG);
    await device.shell('input keyevent KEYCODE_BACK');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const tab = (name: string) => page.locator('nav').last().getByRole('button', { name });
    await tab('Pasti').click();
    await expect(tab('Pasti')).toHaveAttribute('aria-current', 'page');
    await device.shell('input keyevent KEYCODE_BACK');
    await expect(tab('Allenamento')).toHaveAttribute('aria-current', 'page');

    await device.shell('input keyevent KEYCODE_BACK');
    await expect.poll(async () => String(await device.shell('dumpsys activity activities')).match(/ResumedActivity.*$/m)?.[0] ?? '').not.toContain(PKG);
    // chiusa del tutto: il test dopo deve partire da un avvio pulito, non da un'app rimasta in secondo piano
    await device.shell(`am force-stop ${PKG}`);
  });

  test('notifica dell\'allenamento in corso dopo la prima serie', async () => {
    const page = await launchFresh(device);
    await loginAs(page, LUCIA);
    await page.getByRole('button', { name: 'Completa serie 1' }).click();
    await expect.poll(() => notifications().length, { message: 'notifica di Ferro nella barra' }).toBeGreaterThan(0);
    expect(notifications().join('\n')).toMatch(/Chest press/i);
  });

  test('pulsanti della notifica: recupero e serie, anche con l\'app chiusa', async () => {
    const page = await launchFresh(device);
    await loginAs(page, LUCIA);
    // serie fatte nella bozza salvata sul telefono, e fine del recupero nel modello della notifica
    const done = (p: typeof page) => p.evaluate(() => {
      const draft = JSON.parse(localStorage.getItem('irontrack:workout-draft') ?? 'null') as { sets: Record<string, { completed: boolean }[]> } | null;
      return draft ? Object.values(draft.sets).flat().filter((x) => x.completed).length : -1;
    });
    await page.getByRole('button', { name: 'Completa serie 1' }).click();
    await expect.poll(() => notifications().join('\n')).toMatch(/\+30 s/);
    await tapNotice(device, '+30 s');
    await tapNotice(device, 'Salta');
    await expect.poll(() => notifications().join('\n'), { message: 'recupero saltato: torna «Serie fatta»' }).toMatch(/Serie fatta/);
    await tapNotice(device, 'Serie fatta');
    await expect.poll(() => done(page), { message: 'serie segnata nella pagina' }).toBe(2);

    // app tolta dalla memoria dal sistema: a segnare la serie è il codice nativo, la pagina la ritrova quando si riapre
    await tapNotice(device, 'Salta');
    await expect.poll(() => notifications().join('\n')).toMatch(/Serie fatta/);
    await device.shell('input keyevent KEYCODE_HOME');
    await new Promise((r) => setTimeout(r, 2000));
    // `am kill` risparmia le app usate da poco: si chiude il processo da dentro (la build di prova lo permette)
    await device.shell(`run-as ${PKG} sh -c 'kill -9 $(pidof ${PKG})'`);
    await expect.poll(async () => String(await device.shell(`pidof ${PKG} || true`)).trim(), { message: 'app chiusa' }).toBe('');
    await tapNotice(device, 'Serie fatta');
    await expect.poll(() => done3Notice(), { message: 'notifica aggiornata senza l\'app' }).toBe(true);
    const again = await relaunch(device);
    await expect.poll(() => done(again), { message: 'serie ritrovata all\'apertura' }).toBe(3);
  });

  test('Ferro Plus: il Non disturbare si accende alla prima serie e si spegne con Concludi', async () => {
    const zen = () => adb('shell', 'settings', 'get', 'global', 'zen_mode').trim();
    const page = await launchFresh(device);
    adb('shell', 'cmd', 'notification', 'allow_dnd', PKG);
    await loginAs(page, MARIO);
    await setBooleans(`plus/${await uidOf(MARIO)}`, { active: true });
    await page.getByRole('button', { name: 'Account e impostazioni' }).click();
    const plus = page.getByRole('region', { name: 'Ferro Plus' });
    await plus.getByRole('checkbox', { name: 'Non disturbare durante l’allenamento' }).check();
    await expect(plus.getByText('Permesso concesso')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Chiudi' }).first().click();
    expect(zen()).toBe('0');

    await page.getByRole('button', { name: 'Completa serie 1' }).click();
    await expect.poll(zen, { message: 'Non disturbare acceso' }).toBe('1');
    expect(adb('shell', 'dumpsys', 'notification', '--zen')).toContain('Ferro · ');

    await page.getByRole('button', { name: 'Concludi' }).click();
    await page.getByRole('button', { name: 'Salva allenamento' }).click();
    await expect.poll(zen, { message: 'Non disturbare spento' }).toBe('0');
  });

  test('i widget sono registrati nel sistema', async () => {
    const dump = adb('shell', 'dumpsys', 'package', PKG);
    for (const w of ['WorkoutWidget', 'MealsWidget', 'QuoteWidget']) expect(dump).toContain(`.widgets.${w}`);
  });

  test('eliminazione dell\'account dall\'app: via account e dati dal cloud', async () => {
    const page = await launchFresh(device);
    page.on('dialog', (d) => void d.accept());
    await loginAs(page, MARIO);
    await page.getByRole('button', { name: 'Completa serie 1' }).click();
    await page.getByRole('button', { name: 'Concludi' }).click();
    await page.getByRole('button', { name: 'Salva allenamento' }).click();
    const uid = await uidOf(MARIO);
    await expect.poll(async () => (await listDocs(`users/${uid}/sessions`)).length).toBe(1);

    await page.getByRole('button', { name: 'Account e impostazioni' }).click();
    await page.getByRole('button', { name: 'Elimina account e dati' }).click();
    await expect.poll(async () => (await authUsers()).length, { message: 'account eliminato da Authentication' }).toBe(0);
    expect(await listDocs(`users/${uid}/sessions`)).toEqual([]);
    await expect(page.getByRole('button', { name: 'Accedi con Google' }).first()).toBeVisible();
  });

  test('permessi: solo quelli che Ferro usa (Health Connect, notifiche, sveglie, fotocamera)', async () => {
    const dump = adb('shell', 'dumpsys', 'package', PKG);
    const requested = dump.split('requested permissions:')[1]?.split(/install permissions:|runtime permissions:/)[0] ?? '';
    const health = [...requested.matchAll(/android\.permission\.health\.([A-Z0-9_]+)/g)].map((m) => m[1]).sort();
    expect(health).toEqual([
      'READ_ACTIVE_CALORIES_BURNED', 'READ_BODY_FAT', 'READ_DISTANCE', 'READ_EXERCISE', 'READ_HEALTH_DATA_HISTORY', 'READ_HEART_RATE', 'READ_WEIGHT',
      'WRITE_BODY_FAT', 'WRITE_DISTANCE', 'WRITE_EXERCISE', 'WRITE_HYDRATION', 'WRITE_NUTRITION', 'WRITE_WEIGHT'
    ]);
    for (const p of ['POST_NOTIFICATIONS', 'SCHEDULE_EXACT_ALARM', 'CAMERA', 'BLUETOOTH_SCAN', 'BLUETOOTH_CONNECT', 'ACCESS_NETWORK_STATE', 'REQUEST_INSTALL_PACKAGES']) expect(requested).toContain(`android.permission.${p}`);
    // la posizione serve al Bluetooth solo fino ad Android 11: su Android 12+ non deve esserci
    expect(requested).not.toContain('android.permission.ACCESS_COARSE_LOCATION');
    for (const p of ['ACCESS_FINE_LOCATION', 'RECORD_AUDIO', 'READ_CONTACTS', 'com.google.android.gms.permission.AD_ID']) expect(requested).not.toContain(p);
  });

  test('Health Connect: la pagina dei motivi dei permessi si apre e mostra l\'informativa', async () => {
    adb('shell', 'am', 'start', '-a', 'androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE', '-n', `${PKG}/app.capgo.plugin.health.PermissionsRationaleActivity`);
    await expect.poll(() => adb('shell', 'dumpsys', 'activity', 'activities'), { message: 'activity dei motivi in primo piano' })
      .toMatch(/(mResumedActivity|topResumedActivity).*PermissionsRationaleActivity/);
    await device.shell(`am force-stop ${PKG}`);
  });

  test('fotocamera disponibile per il codice a barre dei pasti', async () => {
    const page = await launchFresh(device);
    await page.getByRole('button', { name: 'Usa senza account' }).click();
    const result = await page.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        const n = stream.getVideoTracks().length;
        stream.getTracks().forEach((t) => t.stop());
        return `ok:${n}`;
      } catch (e) {
        return `errore:${(e as Error).name}`;
      }
    });
    expect(result).toBe('ok:1');
  });

  test('fascia cardio: nell\'app il Bluetooth è disponibile (non più «browser non supportato»)', async () => {
    const page = await launchFresh(device);
    await page.getByRole('button', { name: 'Usa senza account' }).click();
    // tema Caselle: il sensore si collega dal pannello con giorno, settimana ed esercizi
    await page.getByRole('button', { name: 'Cambia giorno, settimana o esercizio' }).click();
    await page.getByRole('button', { name: 'Collega sensore cardio' }).click();
    await expect(page.getByRole('button', { name: 'Cerca sensore' })).toBeEnabled();
    await expect(page.getByText('non supporta il Bluetooth')).toHaveCount(0);
  });

  test('l\'app non va in crash all\'avvio (nessun errore JavaScript)', async () => {
    const page = await launchFresh(device);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.getByRole('button', { name: 'Usa senza account' }).click();
    for (const section of ['Scheda', 'Pasti', 'Esercizi', 'Progressi', 'Allenamento']) {
      await page.getByRole('navigation', { name: 'Sezioni' }).getByRole('button', { name: section }).click();
    }
    expect(errors).toEqual([]);
  });
});
