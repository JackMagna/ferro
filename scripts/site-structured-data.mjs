/**
 * Dati strutturati (JSON-LD, schema.org) della pagina di presentazione nelle 5 lingue: app, sito e domande frequenti.
 * Descrizione e domande si leggono dalla pagina stessa, quindi dopo averle cambiate va rilanciato:
 *   node scripts/site-structured-data.mjs
 * Niente voti né recensioni finché non ce ne sono di veri. Il riassunto per le IA è in site/llms.txt.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE = 'https://ferroworkout.com/';
const REPO = 'https://github.com/JackMagna/ferro';
const START = '<!-- dati strutturati: scripts/site-structured-data.mjs -->';
const END = '<!-- /dati strutturati -->';

const FEATURES = {
  it: ['Scheda importata dal Google Sheet del coach, con i carichi riscritti nel foglio', 'Serie per lato, dropset e sostituzione degli esercizi', 'Serie dalla notifica nell\'app Android', 'Foto dei progressi per il coach', 'Serie, carichi, timer di recupero e record', 'Timer per AMRAP, EMOM, Tabata e For Time', 'Oltre 800 esercizi con foto e muscoli', 'Diario dei pasti con calorie, macro e codice a barre', 'Misure del corpo e progressi', 'Health Connect e Apple Salute', 'Import da Strong e Hevy, export TCX per Strava e Garmin', 'Funziona offline e senza account'],
  en: ["Program imported from your coach's Google Sheet, with loads written back into the sheet", 'Left and right sides, drop sets and exercise swaps', 'Sets from the notification in the Android app', 'Progress photos for your coach', 'Sets, loads, rest timer and personal records', 'Timers for AMRAP, EMOM, Tabata and For Time', 'More than 800 exercises with photos and muscles', 'Food diary with calories, macros and barcode scanner', 'Body measurements and progress', 'Health Connect and Apple Health', 'Import from Strong and Hevy, TCX export for Strava and Garmin', 'Works offline and without an account'],
  es: ['Rutina importada del Google Sheet del entrenador, con los pesos escritos de vuelta en la hoja', 'Series por lado, dropsets y cambio de ejercicios', 'Series desde la notificación en la app de Android', 'Fotos de progreso para el entrenador', 'Series, pesos, temporizador de descanso y récords', 'Temporizadores para AMRAP, EMOM, Tabata y For Time', 'Más de 800 ejercicios con fotos y músculos', 'Diario de comidas con calorías, macros y código de barras', 'Medidas corporales y progreso', 'Health Connect y Apple Salud', 'Importación desde Strong y Hevy, exportación TCX para Strava y Garmin', 'Funciona sin conexión y sin cuenta'],
  fr: ['Programme importé du Google Sheet du coach, avec les charges réécrites dans la feuille', 'Séries par côté, dégressives et remplacement d\'exercices', 'Séries depuis la notification dans l\'app Android', 'Photos de suivi pour le coach', 'Séries, charges, minuteur de récupération et records', 'Minuteurs pour AMRAP, EMOM, Tabata et For Time', 'Plus de 800 exercices avec photos et muscles', 'Journal des repas avec calories, macros et code-barres', 'Mensurations et progrès', 'Health Connect et Apple Santé', 'Import depuis Strong et Hevy, export TCX pour Strava et Garmin', 'Fonctionne hors ligne et sans compte'],
  de: ['Trainingsplan aus dem Google Sheet des Coaches, Gewichte werden ins Sheet zurückgeschrieben', 'Sätze pro Seite, Dropsätze und Übungstausch', 'Sätze aus der Benachrichtigung in der Android-App', 'Fortschrittsfotos für den Coach', 'Sätze, Gewichte, Pausentimer und Rekorde', 'Timer für AMRAP, EMOM, Tabata und For Time', 'Über 800 Übungen mit Fotos und Muskeln', 'Ernährungstagebuch mit Kalorien, Makros und Barcode-Scanner', 'Körpermaße und Fortschritt', 'Health Connect und Apple Health', 'Import aus Strong und Hevy, TCX-Export für Strava und Garmin', 'Funktioniert offline und ohne Konto']
};

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (e) => ENTITIES[e]).replace(/\s+/g, ' ').trim();

function graph(html, lang) {
  const url = lang === 'it' ? SITE : `${SITE}${lang}/`;
  const description = text(html.match(/<meta name="description" content="([^"]*)"/)[1]);
  const faq = [...html.matchAll(/<details><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/gs)];
  if (!faq.length) throw new Error(`Nessuna domanda trovata nella pagina ${lang}`);
  const publisher = { '@id': `${SITE}#organization` };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': `${SITE}#organization`, name: 'Ferro', url: SITE, logo: `${SITE}app/icon-512.png`, sameAs: [REPO] },
      { '@type': 'WebSite', '@id': `${SITE}#website`, name: 'Ferro', url: SITE, inLanguage: Object.keys(FEATURES), publisher },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE}#app`,
        name: 'Ferro',
        url,
        description,
        applicationCategory: 'HealthApplication',
        applicationSubCategory: 'Workout tracker',
        operatingSystem: 'Android, iOS, Windows, macOS, Linux',
        inLanguage: Object.keys(FEATURES),
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
        featureList: FEATURES[lang],
        image: `${SITE}sito/img/ferro-social.png`,
        screenshot: ['allenamento-classico-dark', 'scheda-classico-dark', 'progressi-brace-dark', 'pasti-grafite-light'].map((n) => `${SITE}sito/img/${n}.webp`),
        installUrl: `${SITE}app/`,
        downloadUrl: `${REPO}/releases/latest/download/ferro-release.apk`,
        license: 'https://www.gnu.org/licenses/gpl-3.0.html',
        publisher
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        url,
        inLanguage: lang,
        about: { '@id': `${SITE}#app` },
        mainEntity: faq.map(([, q, a]) => ({ '@type': 'Question', name: text(q), acceptedAnswer: { '@type': 'Answer', text: text(a) } }))
      }
    ]
  };
}

for (const lang of Object.keys(FEATURES)) {
  const file = fileURLToPath(new URL(`../site/${lang === 'it' ? '' : `${lang}/`}index.html`, import.meta.url));
  const html = readFileSync(file, 'utf8');
  const json = JSON.stringify(graph(html, lang), null, 1).replace(/</g, '\\u003c');
  const block = `${START}\n<script type="application/ld+json">\n${json}\n</script>\n${END}`;
  const from = html.indexOf(START);
  const next = from >= 0
    ? html.slice(0, from) + block + html.slice(html.indexOf(END) + END.length)
    : html.replace('<link rel="icon"', () => `${block}\n<link rel="icon"`);
  writeFileSync(file, next);
}
