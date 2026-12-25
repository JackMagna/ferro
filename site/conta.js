// Statistiche anonime del sito: conta visite e tocchi sui pulsanti di download (api/conta).
// Niente cookie: dal dispositivo legge solo la scelta di non essere contati (privacypolicy.html o app). Mai l'indirizzo completo: in /scheda/ e /coach/ contiene l'id del foglio.
(function () {
  try {
    var nav = window.navigator;
    if (nav.webdriver || nav.globalPrivacyControl || nav.doNotTrack === '1') return;
    try { if (localStorage.getItem('irontrack:usage-count') === '"off"') return; } catch (e) {}
    // ferroAltrove: la pagina sta per mandare altrove (lingua o app installata, vedi index.html)
    if (window.ferroAltrove) return;

    var path = window.location.pathname.replace(/index\.html$/, '');
    var pages = { '/': 'it', '/en/': 'en', '/es/': 'es', '/fr/': 'fr', '/de/': 'de', '/coach/': 'coach', '/scheda/': 'scheda', '/novita.html': 'novita', '/novita': 'novita' };
    if (!pages.hasOwnProperty(path)) return;
    var page = pages[path];

    var send = function (event) {
      try {
        var body = JSON.stringify({ e: event, p: page });
        // keepalive: l'invio finisce anche se il tocco porta fuori dalla pagina, senza far aspettare il download
        if (window.fetch) {
          window.fetch('/api/conta', {
            method: 'POST', body: body, keepalive: true, credentials: 'omit', referrerPolicy: 'origin',
            headers: { 'Content-Type': 'text/plain' }
          }).catch(function () {});
        } else if (nav.sendBeacon) {
          nav.sendBeacon('/api/conta', body);
        }
      } catch (e) {}
    };

    // app=assente: Android ha riaperto /scheda/ perché l'app non c'è, la visita è già contata
    if (!/[?&]app=assente/.test(window.location.search)) send('visita');

    document.addEventListener('click', function (e) {
      for (var el = e.target; el && el.getAttribute; el = el.parentNode) {
        if (el.getAttribute('data-apk') !== null || el.getAttribute('data-download') !== null) { send('scarica'); return; }
      }
    });
  } catch (e) {}
})();
