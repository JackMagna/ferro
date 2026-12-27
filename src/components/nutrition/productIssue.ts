import type { ProductIssue } from '../../lib/offMap';
import { t } from '../../lib/i18n';

/** Avviso accanto alle calorie quando i valori del prodotto non erano completi o non tornavano. */
export const ISSUE_TEXT: Record<ProductIssue | 'senza-kcal', string> = {
  'da-macro': t('Le calorie dichiarate mancano o sono sbagliate: le ho calcolate da proteine, carboidrati e grassi (≈).'),
  'da-kj': t('Il prodotto aveva i kJ al posto delle kcal: li ho convertiti. Controlla sull’etichetta.'),
  'da-controllare': t('I valori di questo prodotto non tornano tra loro: controllali sull’etichetta.'),
  'senza-kcal': t('Questo prodotto non indica le calorie: scrivile leggendole dall’etichetta.')
};
