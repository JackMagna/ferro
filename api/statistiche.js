// GET /api/statistiche: solo per il proprietario, con l'ID token di Firebase.
import { gestisciStatistiche } from './_lib/statistiche.js';

export default {
  async fetch(request) {
    return gestisciStatistiche(request);
  }
};
