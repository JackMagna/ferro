import { describe, expect, it } from 'vitest';
import { emailFormError } from '../emailAuth';

describe('modulo email e password', () => {
  it('controlla l’indirizzo in ogni modalità', () => {
    expect(emailFormError('signin', 'mario', 'x')).toMatch(/non è valido/);
    expect(emailFormError('reset', ' mario@example.com ', '')).toBeNull();
  });
  it('chiede la password per entrare e almeno 8 caratteri per registrarsi', () => {
    expect(emailFormError('signin', 'mario@example.com', '')).toMatch(/password/);
    expect(emailFormError('signin', 'mario@example.com', 'corta')).toBeNull();
    expect(emailFormError('signup', 'mario@example.com', 'corta')).toMatch(/8 caratteri/);
    expect(emailFormError('signup', 'mario@example.com', 'lunga-abbastanza')).toBeNull();
  });
});
