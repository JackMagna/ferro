// Controllo dell'ID token di Firebase senza SDK di amministrazione: firma con le chiavi pubbliche di Google.
import { createRemoteJWKSet, jwtVerify } from 'jose';

const CHIAVI_GOOGLE = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));

/** L'uid di chi ha mandato il token, oppure null se manca o non è valido. Lancia un errore se le chiavi di Google non arrivano. `jwks` si cambia solo nei test. */
export async function uidDalToken(request, jwks = CHIAVI_GOOGLE) {
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const progetto = process.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0984682805';
  try {
    const { payload } = await jwtVerify(token, jwks, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${progetto}`,
      audience: progetto,
      requiredClaims: ['exp', 'sub']
    });
    return typeof payload.sub === 'string' && payload.sub ? payload.sub : null;
  } catch (errore) {
    // chiavi di Google non raggiungibili: non è colpa del token
    if (!errore?.code || errore.code === 'ERR_JWKS_TIMEOUT' || errore.code === 'ERR_JOSE_GENERIC') throw errore;
    return null;
  }
}
