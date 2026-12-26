import type { Badge } from '../../lib/goals';
import { t } from '../../lib/i18n';

/** Casella del badge: piena se preso, solo il contorno se manca. Il testo sotto lo mette chi la usa. */
export function BadgeTile({ badge, earned, size = 'md' }: { badge: Badge; earned: boolean; size?: 'md' | 'lg' }) {
  const unit = { settimane: t('sett.'), allenamenti: t('allen.'), volume: t('t') }[badge.kind];
  const shape = { settimane: 'rounded-[28%]', allenamenti: 'rounded-full', volume: 'rounded-[28%_28%_50%_50%]' }[badge.kind];
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 flex-col items-center justify-center ${shape} ${size === 'lg' ? 'h-32 w-32' : 'h-16 w-16'} ${earned ? 'bg-plate text-plate-ink' : 'border-2 border-dashed border-line text-faint'}`}
    >
      <span className={`font-display font-bold leading-none ${size === 'lg' ? 'text-5xl' : badge.mark.length > 3 ? 'text-lg' : 'text-2xl'}`}>{badge.mark}</span>
      <span className={`leading-tight ${size === 'lg' ? 'text-base' : 'text-xs'} font-semibold`}>{unit}</span>
    </span>
  );
}
