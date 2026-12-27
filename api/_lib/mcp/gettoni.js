// Gettoni cifrati (JWE): il server non conserva nessuna credenziale. Dentro c'è l'accesso Firebase della singola persona,
// leggibile solo con FERRO_MCP_KEY: chi tiene il gettone (Claude, ChatGPT, Gemini) non può aprirlo né usarlo altrove.
import { EncryptJWT, jwtDecrypt } from 'jose';
import { chiaveGettoni, risorsa } from './config.js';

/** `uso` separa codice, accesso e rinnovo: uno non può passare per un altro. */
export async function cifra(uso, dati, secondi) {
  return new EncryptJWT(dati)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuedAt()
    .setIssuer(risorsa())
    .setAudience(uso)
    .setExpirationTime(Math.floor(Date.now() / 1000) + secondi)
    .encrypt(chiaveGettoni());
}

/** I dati del gettone, o null se è scaduto, alterato o fatto per un altro uso. */
export async function decifra(uso, gettone) {
  if (typeof gettone !== 'string' || !gettone || gettone.length > 12_000) return null;
  try {
    const { payload } = await jwtDecrypt(gettone, chiaveGettoni(), {
      issuer: risorsa(), audience: uso, keyManagementAlgorithms: ['dir'], contentEncryptionAlgorithms: ['A256GCM'], requiredClaims: ['exp']
    });
    return payload;
  } catch {
    return null;
  }
}
