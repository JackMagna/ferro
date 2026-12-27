import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ToastProvider } from './components/ui/Toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/instrument-sans/latin-400.css';
import '@fontsource/instrument-sans/latin-500.css';
import '@fontsource/instrument-sans/latin-600.css';
import '@fontsource/bricolage-grotesque/latin-600.css';
import '@fontsource/bricolage-grotesque/latin-700.css';
import '@fontsource/space-mono/latin-400.css';
import '@fontsource/space-mono/latin-700.css';
import '@fontsource/doto/latin-800.css';
import '@fontsource/onest/latin-400.css';
import '@fontsource/onest/latin-500.css';
import '@fontsource/onest/latin-600.css';
import '@fontsource/onest/latin-700.css';
import './index.css';
import { initTheme } from './lib/theme';
import { initMotion } from './lib/motion';
import { initLook } from './services/look';
import { initAppState } from './services/appState';
import { installErrorReporting } from './services/errorReports';
import { installUsageCount } from './services/usage';

initTheme();
initMotion();
initLook();
initAppState();
// errori anonimi: registro sul dispositivo e, con un account, Firestore (Account e dati → Segnalazioni di errore)
installErrorReporting();
// conteggio anonimo delle aperture (Account e dati → Statistiche anonime)
installUsageCount();

// Dopo un nuovo deploy il telefono può avere in cache file vecchi: si ricarica una volta sola.
const hadController = !!navigator.serviceWorker?.controller;
let reloaded = false;
navigator.serviceWorker?.addEventListener('controllerchange', () => {
  if (hadController && !reloaded) {
    reloaded = true;
    window.location.reload();
  }
});
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('irontrack:preload-reload')) return;
  sessionStorage.setItem('irontrack:preload-reload', '1');
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ToastProvider>
        <App />
      </ToastProvider>
    </ErrorBoundary>
  </StrictMode>
);
