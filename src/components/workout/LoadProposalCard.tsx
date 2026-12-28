import type { LoadProposal } from '../../lib/progression';
import { formatLoad } from '../../lib/ids';
import { t } from '../../lib/i18n';
import { Button } from '../ui/Button';

const range = (list: number[]) => {
  const min = Math.min(...list);
  const max = Math.max(...list);
  return `${min === max ? formatLoad(min) : `${formatLoad(min)}-${formatLoad(max)}`}\u00a0kg`;
};

/** Carico proposto per oggi: si applica solo toccando «Usa»; chi lo ignora resta al peso dell'ultima volta. */
export function LoadProposalCard({ proposal, applied, onApply, onUndo }: { proposal: LoadProposal; applied: boolean; onApply: () => void; onUndo: () => void }) {
  const load = range(proposal.to);
  const why = proposal.why === 'coach' ? t('La scheda chiede più peso')
    : proposal.why === 'completato' ? t('Ultima volta: ripetizioni tutte fatte')
      : t('Ripetizioni mancate per due volte');
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-line bg-raised py-2 pl-3 pr-2" role="status">
      <p className="min-w-0 flex-1 leading-tight">
        <span className="block font-semibold">{applied ? t('Oggi {load}', { load }) : proposal.kind === 'su' ? t('Oggi prova {load}', { load }) : t('Oggi scendi a {load}', { load })}</span>
        <span className="text-sm text-muted">{applied ? t('Ultima volta {load}', { load: range(proposal.from) }) : why}</span>
      </p>
      {applied ? <Button onClick={onUndo}>{t('Annulla')}</Button> : <Button variant="primary" onClick={onApply}>{t('Usa')}</Button>}
    </div>
  );
}
