// Prova la PWA su iPhone, iPad e telefoni pieghevoli simulati (Chromium con emulazione del dispositivo).
// Per ogni dispositivo: dimensioni dello schermo, aree sicure (notch, Dynamic Island, barra Home) e, per i
// pieghevoli a doppio schermo, la cerniera (env(viewport-segment-*), media query *-viewport-segments).
// Fotografa le sezioni principali e controlla in automatico:
//   - scorrimento orizzontale della pagina (qualcosa esce di lato);
//   - pulsanti fissi che finiscono sotto il notch, la Dynamic Island o la barra Home;
//   - pulsanti tagliati in due dalla cerniera del Surface Duo / dei pieghevoli a doppio schermo.
// Dati finti (scripts/store-demo.mjs), app senza account.
//
// Uso: node scripts/device-check.mjs            (compila, serve con vite preview, fotografa in device-check/)
//      DEVICES=iphone-16,duo-doppio node scripts/device-check.mjs     solo alcuni dispositivi
//      NO_BUILD=1 node scripts/device-check.mjs                       usa la build e il server già avviati
//      ENGINE=webkit node scripts/device-check.mjs                    con il motore di Safari (iPhone e iPad)
//      La build vuole VITE_FIREBASE_API_KEY: qui basta un valore finto (l'app gira senza account).
//      Esce con errore se trova problemi (workflow «Prova dispositivi»).
// Il motore è Chromium: impaginazione, aree sicure e cerniera sono simulate fedelmente; Safari (WebKit)
// va provato a parte (vedi la tabella dei limiti in fondo al rapporto).
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, webkit } from '@playwright/test';
import { BASE, demoData, startPreview } from './store-demo.mjs';

const OUT = process.env.OUT ?? 'device-check';
const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 15; SM-F966B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';

/** inset: aree sicure in px CSS (app aperta dalla Home, a tutto schermo); hinge: cerniera (verticale = schermi affiancati) */
const DEVICES = [
  { id: 'iphone-se', name: 'iPhone SE (3ª gen.)', w: 375, h: 667, dpr: 2, ua: IOS_UA, inset: { top: 20, bottom: 0 } },
  { id: 'iphone-16', name: 'iPhone 16 / 17', w: 393, h: 852, dpr: 3, ua: IOS_UA, inset: { top: 59, bottom: 34 } },
  { id: 'iphone-17-pro-max', name: 'iPhone 17 Pro Max', w: 440, h: 956, dpr: 3, ua: IOS_UA, inset: { top: 62, bottom: 34 } },
  { id: 'iphone-16-orizzontale', name: 'iPhone 16 in orizzontale', w: 852, h: 393, dpr: 3, ua: IOS_UA, inset: { left: 59, right: 59, bottom: 21 } },
  // iPhone Fold (settembre 2026): misure dalle indiscrezioni (esterno 2088 × 1422, interno 2713 × 1920, piega senza segno),
  // a 3 pixel per punto. L'interno è più largo che alto, come un iPad mini in orizzontale; nessuna cerniera da evitare.
  { id: 'iphone-fold-chiuso', name: 'iPhone Fold chiuso', w: 474, h: 696, dpr: 3, ua: IOS_UA, inset: { top: 50, bottom: 34 } },
  { id: 'iphone-fold-aperto', name: 'iPhone Fold aperto', w: 904, h: 640, dpr: 3, ua: IOS_UA, inset: { top: 32, bottom: 20 } },
  { id: 'iphone-fold-aperto-verticale', name: 'iPhone Fold aperto, girato in verticale', w: 640, h: 904, dpr: 3, ua: IOS_UA, inset: { top: 32, bottom: 20 } },
  { id: 'ipad-mini', name: 'iPad mini', w: 744, h: 1133, dpr: 2, ua: IPAD_UA, inset: { top: 24, bottom: 20 }, touch: true },
  { id: 'ipad-pro-11-orizzontale', name: 'iPad Pro 11" in orizzontale', w: 1194, h: 834, dpr: 2, ua: IPAD_UA, inset: { top: 24, bottom: 20 }, touch: true },
  { id: 'fold7-chiuso', name: 'Galaxy Z Fold 7 chiuso', w: 384, h: 952, dpr: 2.8, ua: ANDROID_UA, inset: { top: 32, bottom: 24 } },
  { id: 'fold7-aperto', name: 'Galaxy Z Fold 7 aperto', w: 768, h: 870, dpr: 2.8, ua: ANDROID_UA, inset: { top: 32, bottom: 24 } },
  { id: 'flip7', name: 'Galaxy Z Flip 7', w: 412, h: 1004, dpr: 2.6, ua: ANDROID_UA, inset: { top: 32, bottom: 24 } },
  { id: 'duo-singolo', name: 'Surface Duo 2, uno schermo', w: 540, h: 720, dpr: 2.5, ua: ANDROID_UA, inset: { top: 24, bottom: 24 } },
  { id: 'duo-doppio', name: 'Surface Duo 2, due schermi affiancati', w: 1114, h: 720, dpr: 2.5, ua: ANDROID_UA, inset: { top: 24, bottom: 24 }, hinge: { orientation: 'vertical', offset: 540, maskLength: 34 } },
  { id: 'duo-libro', name: 'Surface Duo 2, due schermi uno sopra l\'altro', w: 720, h: 1114, dpr: 2.5, ua: ANDROID_UA, inset: { top: 24, bottom: 24 }, hinge: { orientation: 'horizontal', offset: 540, maskLength: 34 } }
];

const SCREENS = [
  { id: '01-allenamento', run: async (page) => { await nav(page, 'Allenamento'); await top(page); } },
  { id: '02-recupero', run: async (page) => { await page.getByRole('button', { name: 'Completa serie 1' }).click(); await page.waitForTimeout(1200); } },
  { id: '03-scheda', run: async (page) => { await nav(page, 'Scheda'); await top(page); } },
  { id: '04-pasti', run: async (page) => { await nav(page, 'Pasti'); await top(page); } },
  { id: '05-esercizi', run: async (page) => { await nav(page, 'Esercizi'); await top(page); } },
  { id: '06-progressi', run: async (page) => { await nav(page, 'Progressi'); await top(page); } },
  { id: '07-account', run: async (page) => { await page.locator('[data-tour="account"]:visible').first().click(); await page.waitForTimeout(600); } },
  { id: '08-fondo-allenamento', run: async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(300); await nav(page, 'Allenamento'); await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); }); } }
];

async function nav(page, name) {
  await page.getByRole('navigation', { name: 'Sezioni' }).getByRole('button', { name }).click();
  await page.waitForTimeout(500);
}
async function top(page) {
  await page.evaluate(() => { window.scrollTo(0, 0); });
}

/** Problemi misurabili nella schermata attuale. */
function audit({ inset, hinge }) {
  const W = innerWidth, H = innerHeight;
  const out = [];
  const label = (el) => (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 50);
  const fixedAncestor = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const p = getComputedStyle(e).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  };
  // dentro una fila che scorre di lato (elenco esercizi, serie): uscire dallo schermo è voluto
  const inScroller = (el) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const o = getComputedStyle(e).overflowX;
      if ((o === 'auto' || o === 'scroll' || o === 'hidden') && e.scrollWidth > e.clientWidth) return true;
    }
    return false;
  };
  // nascosto da un contenitore che scorre (es. il fondo di una finestra a comparsa): non si vede, non conta
  const clipped = (el, r) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.overflowY === 'visible' && s.overflowX === 'visible') continue;
      const c = e.getBoundingClientRect();
      if (r.bottom > c.bottom + 1 || r.top < c.top - 1 || r.right > c.right + 1 || r.left < c.left - 1) return true;
    }
    return false;
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  };
  // il pulsante è davvero in cima (non coperto da un altro strato)?
  const onTop = (el, r) => {
    const x = Math.min(W - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(H - 1, Math.max(0, r.top + r.height / 2));
    const hit = document.elementFromPoint(x, y);
    return !!hit && (el === hit || el.contains(hit) || hit.contains(el));
  };
  const sw = document.documentElement.scrollWidth;
  if (sw > W + 1) out.push({ kind: 'overflow', detail: `pagina larga ${sw}px su ${W}px: scorre di lato` });
  const controls = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="radio"], [role="tab"]')].filter(visible);
  for (const el of controls) {
    const r = el.getBoundingClientRect();
    if (!onTop(el, r) || clipped(el, r)) continue;
    if (fixedAncestor(el)) {
      if (inset.top && r.top < inset.top - 1) out.push({ kind: 'area-sicura', detail: `«${label(el)}» sotto il notch/barra di stato (y=${Math.round(r.top)}, area ${inset.top})` });
      if (inset.bottom && r.bottom > H - inset.bottom + 1) out.push({ kind: 'area-sicura', detail: `«${label(el)}» sotto la barra Home (fondo ${Math.round(r.bottom)} > ${H - inset.bottom})` });
      if (inset.left && r.left < inset.left - 1) out.push({ kind: 'area-sicura', detail: `«${label(el)}» sotto il notch a sinistra (x=${Math.round(r.left)}, area ${inset.left})` });
      if (inset.right && r.right > W - inset.right + 1) out.push({ kind: 'area-sicura', detail: `«${label(el)}» sotto il notch a destra (fine ${Math.round(r.right)} > ${W - inset.right})` });
    }
    if ((r.right > W + 1 || r.left < -1) && !inScroller(el)) out.push({ kind: 'tagliato', detail: `«${label(el)}» esce dallo schermo (${Math.round(r.left)}–${Math.round(r.right)} su ${W})` });
    // cerniera orizzontale: il contenuto che scorre ci passa sopra per forza, contano solo gli elementi fissi
    if (hinge && (hinge.orientation === 'vertical' || fixedAncestor(el))) {
      const a = hinge.offset, b = hinge.offset + hinge.maskLength;
      const [lo, hi] = hinge.orientation === 'vertical' ? [r.left, r.right] : [r.top, r.bottom];
      if (lo < b - 2 && hi > a + 2) out.push({ kind: 'cerniera', detail: `«${label(el)}» attraversa la cerniera (${Math.round(lo)}–${Math.round(hi)}, cerniera ${a}–${b})` });
    }
  }
  return out;
}

if (!process.env.NO_BUILD) var server = await startPreview();
const only = process.env.DEVICES?.split(',');
// ENGINE=webkit: il motore di Safari (solo iPhone e iPad; niente aree sicure né cerniera, che WebKit non sa simulare)
const isWebKit = process.env.ENGINE === 'webkit';
const browser = isWebKit ? await webkit.launch() : await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const report = [];
for (const d of DEVICES.filter((x) => (!only || only.includes(x.id)) && (!isWebKit || x.ua !== ANDROID_UA))) {
  const inset = { top: 0, bottom: 0, left: 0, right: 0, ...(isWebKit ? {} : d.inset) };
  const mobile = !d.ua.includes('Macintosh');
  const context = await browser.newContext({
    viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.dpr, isMobile: mobile, hasTouch: true, userAgent: d.ua,
    locale: 'it-IT', timezoneId: 'Europe/Rome', serviceWorkers: 'block', colorScheme: 'dark'
  });
  await context.addInitScript(() => {
    localStorage.setItem('irontrack:guest', 'true');
    localStorage.setItem('irontrack:consent', JSON.stringify({ version: 1, at: new Date().toISOString() }));
    localStorage.setItem('irontrack:consent-asked', 'true');
    localStorage.setItem('irontrack:tour', JSON.stringify({ v: 99, status: 'done' }));
  });
  const page = await context.newPage();
  const cdp = isWebKit ? null : await context.newCDPSession(page);
  // la cerniera passa solo da qui (setDisplayFeaturesOverride da solo non crea i segmenti)
  if (cdp && d.hinge) await cdp.send('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: d.dpr, mobile: true, displayFeature: d.hinge });
  await cdp?.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE);
  await page.getByRole('navigation', { name: 'Sezioni' }).first().waitFor();
  const program = await page.evaluate(() => JSON.parse(localStorage.getItem('irontrack:local-data') ?? '{}').program);
  await page.evaluate((data) => { localStorage.setItem('irontrack:local-data', JSON.stringify(data)); localStorage.removeItem('irontrack:workout-draft'); }, demoData(program));
  // ricaricare a metà di un download fa segnalare a WebKit un errore JS che non è dell'app
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await page.reload();
  await page.getByRole('navigation', { name: 'Sezioni' }).first().waitFor();
  mkdirSync(`${OUT}/${d.id}`, { recursive: true });
  const found = [];
  for (const s of SCREENS) {
    try {
      await s.run(page);
      await page.waitForTimeout(400);
      // page.screenshot di Playwright rimette le metriche dello schermo e toglie la cerniera: si fotografa via CDP
      if (cdp && d.hinge) writeFileSync(`${OUT}/${d.id}/${s.id}.png`, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      else await page.screenshot({ path: `${OUT}/${d.id}/${s.id}.png` });
      for (const p of await page.evaluate(audit, { inset, hinge: d.hinge })) found.push({ screen: s.id, ...p });
    } catch (e) {
      found.push({ screen: s.id, kind: 'errore', detail: String(e.message).split('\n')[0] });
    }
  }
  for (const e of errors) found.push({ screen: '-', kind: 'errore-js', detail: e });
  // stesso problema su più schermate: una riga sola
  const uniq = [...new Map(found.map((f) => [`${f.kind}|${f.detail}`, f])).values()];
  report.push({ device: d.name, id: d.id, size: `${d.w}×${d.h}`, problems: uniq });
  console.log(`${d.name}: ${uniq.length ? uniq.length + ' problemi' : 'ok'}`);
  for (const p of uniq) console.log(`  [${p.kind}] ${p.screen}: ${p.detail}`);
  await context.close();
}
writeFileSync(`${OUT}/rapporto.json`, JSON.stringify(report, null, 2));
await browser.close();
server?.kill();
if (report.some((r) => r.problems.length)) process.exitCode = 1;
