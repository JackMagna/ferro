/**
 * Avvisa Bing, Yandex, Seznam, Naver e gli altri motori che usano IndexNow che le pagine sono nuove o cambiate.
 * Gli indirizzi si leggono dalle sitemap online. Da rilanciare dopo aver pubblicato pagine nuove:
 *   node scripts/indexnow.mjs          invia
 *   node scripts/indexnow.mjs --prova  mostra soltanto che cosa invierebbe
 *
 * KEY non è un segreto: il protocollo vuole che sia pubblica, nel file {KEY}.txt del sito (site/ e radice di
 * ferro-esercizi). Serve solo a dimostrare che il sito è nostro. Google non usa IndexNow: lì c'è Search Console.
 */
const KEY = '92c66ac99ae9bbdeae5cf78532fbd959';
const SITES = ['https://ferroworkout.com/', 'https://jackmagna.github.io/ferro-esercizi/'];
const dryRun = process.argv.includes('--prova');

async function read(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

for (const site of SITES) {
  try {
    const keyLocation = `${site}${KEY}.txt`;
    if ((await read(keyLocation)).trim() !== KEY) throw new Error(`${keyLocation}: contenuto sbagliato`);
    const urlList = [...(await read(`${site}sitemap.xml`)).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    if (!urlList.length) throw new Error(`${site}: sitemap vuota`);
    console.log(`${site}: ${urlList.length} pagine\n  ${urlList.join('\n  ')}`);
    if (dryRun) continue;
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: new URL(site).host, key: KEY, keyLocation, urlList }),
    });
    // 200: accettato; 202: accettato, chiave ancora da controllare.
    if (!res.ok) throw new Error(`IndexNow: HTTP ${res.status} ${await res.text()}`);
    console.log(`  inviate (HTTP ${res.status})`);
  } catch (e) {
    console.error(`${site}: ${e.message}`);
    process.exitCode = 1;
  }
}
