import { t } from './i18n';

export type EmailMode = 'signin' | 'signup' | 'reset';

export const MIN_PASSWORD = 8;

/** Controlli prima di chiamare Firebase: messaggi chiari senza aspettare la rete. */
export function emailFormError(mode: EmailMode, email: string, password: string): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return t("L'indirizzo email non è valido.");
  if (mode === 'reset') return null;
  if (!password) return t('Scrivi la password del tuo account.');
  if (mode === 'signup' && password.length < MIN_PASSWORD) return t('La password deve avere almeno 8 caratteri.');
  return null;
}
