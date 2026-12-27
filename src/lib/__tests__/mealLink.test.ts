import { describe, expect, it } from 'vitest';
import { MAX_LINK_FOODS, MEAL_LINK_PROMPT, alreadyLogged, findMealLink, readMealHash, readMealLink } from '../mealLink';
import type { FoodEntry } from '../../types';

const TODAY = '2026-12-27';
const read = (hash: string) => readMealHash(hash, TODAY);

describe('link del pasto preparato da un assistente', () => {
  it('legge pasto, data e cibi con tutti i valori', () => {
    expect(read('#pasto=pranzo&data=2026-12-26&cibo=Pasta+al+pomodoro;250;380;12;70.5;5;4;8;1&cibo=Caff%C3%A8;;2;;;;;;')).toEqual({
      mealType: 'pranzo', date: '2026-12-26',
      foods: [
        { name: 'Pasta al pomodoro', grams: 250, kcal: 380, kcalEstimated: undefined, proteinG: 12, carbsG: 70.5, fatG: 5, fiberG: 4, sugarG: 8, saltG: 1 },
        { name: 'Caffè', grams: undefined, kcal: 2, kcalEstimated: undefined, proteinG: undefined, carbsG: undefined, fatG: undefined, fiberG: undefined, sugarG: undefined, saltG: undefined }
      ]
    });
  });
  it('l’esempio nelle istruzioni è un link valido', () => {
    const example = MEAL_LINK_PROMPT.split('\n').at(-1)!;
    expect(readMealLink(example, TODAY)).toMatchObject({ mealType: 'pranzo', foods: [{ name: 'Pasta al pomodoro', kcal: 380 }, { name: 'Mela', kcal: 78, saltG: undefined }] });
  });
  it('calorie mancanti: calcolate dai macro completi, altrimenti restano da scrivere', () => {
    expect(read('#cibo=Riso;100;;7;78;1')?.foods[0]).toMatchObject({ kcal: 349, kcalEstimated: true });
    expect(read('#cibo=Riso;100;0;7;78;1')?.foods[0]).toMatchObject({ kcal: 349, kcalEstimated: true });
    expect(read('#cibo=Riso;100;;7')?.foods[0].kcal).toBeUndefined();
    expect(read('#cibo=Acqua;500;0;0;0;0')?.foods[0].kcal).toBe(0);
  });
  it('scarta numeri non credibili o scritti male', () => {
    expect(read('#cibo=X;-5;99999;1e3;abc;5001;NaN')?.foods[0]).toMatchObject({ name: 'X', grams: undefined, kcal: undefined, proteinG: undefined, carbsG: undefined, fatG: undefined });
  });
  it('tipo di pasto e data fuori posto non vengono usati', () => {
    expect(read('#pasto=brunch&cibo=X;;100')?.mealType).toBe('altro');
    for (const date of ['2026-12-30', '2024-01-01', '2026-02-30', '27/12/2026', '']) expect(read(`#data=${date}&cibo=X;;100`)?.date).toBeUndefined();
    expect(read('#data=2026-12-28&cibo=X;;100')?.date).toBe('2026-12-28');
  });
  it('limita quanti cibi, quanto è lungo il nome e il link; pulisce i caratteri invisibili', () => {
    expect(read(`#${'cibo=X;;1&'.repeat(50)}`)?.foods).toHaveLength(MAX_LINK_FOODS);
    expect(read(`#cibo=${'a'.repeat(300)};;1`)?.foods[0].name).toHaveLength(80);
    expect(read(`#cibo=${'a'.repeat(7000)};;1`)).toBeNull();
    expect(read('#cibo=Pa%00ne%E2%80%AE%0A;;1')?.foods[0].name).toBe('Pa ne');
  });
  it('senza cibi non è un link del pasto', () => {
    for (const hash of ['', '#', '#pasto=pranzo', '#cibo=;100;200', '#altro']) expect(read(hash)).toBeNull();
  });
  it('riconosce la pagina del sito e l’app, non altri percorsi', () => {
    expect(readMealLink('https://ferroworkout.com/pasto/#cibo=X;;1', TODAY)).not.toBeNull();
    expect(readMealLink('https://ferroworkout.com/app/#cibo=X;;1', TODAY)).not.toBeNull();
    expect(readMealLink('https://ferroworkout.com/scheda/#cibo=X;;1', TODAY)).toBeNull();
    expect(readMealLink('javascript:alert(1)#cibo=X;;1', TODAY)).toBeNull();
  });
  it('trova il link nella risposta incollata, anche in Markdown', () => {
    const url = 'https://ferroworkout.com/pasto/#pasto=cena&cibo=Mela;150;78;0.4;20;0.3;3.6;16;';
    for (const text of [`Ecco: [Apri in Ferro](${url})`, `Ecco il link: ${url}.`, `<${url}>`, `\`${url}\``]) {
      expect(findMealLink(text, TODAY)).toMatchObject({ mealType: 'cena', foods: [{ name: 'Mela', kcal: 78 }] });
    }
    expect(findMealLink('niente link qui, https://example.com', TODAY)).toBeNull();
  });
  it('si accorge se il pasto è già nel diario', () => {
    const meals: FoodEntry[] = [{ id: '1', date: TODAY, mealType: 'pranzo', name: 'Mela', kcal: 78 }];
    expect(alreadyLogged([{ name: 'Mela', kcal: 78 }], meals, TODAY, 'pranzo')).toBe(true);
    expect(alreadyLogged([{ name: 'Mela', kcal: 78 }], meals, TODAY, 'cena')).toBe(false);
    expect(alreadyLogged([{ name: 'Mela', kcal: 78 }, { name: 'Pane', kcal: 200 }], meals, TODAY, 'pranzo')).toBe(false);
    expect(alreadyLogged([], meals, TODAY, 'pranzo')).toBe(false);
  });
});
