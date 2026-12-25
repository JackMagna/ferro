// POST /api/conta: pubblico, conta visite, click sul download e uso dell'app.
import { gestisciConta } from './_lib/conta.js';

export default {
  async fetch(request) {
    return gestisciConta(request);
  }
};
