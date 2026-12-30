import { useState } from 'react';
import { MCP_URL, type AssistantGrant } from '../../lib/assistant';
import { locale, t } from '../../lib/i18n';
import { Button } from '../ui/Button';
import { Copy, Unlink } from '../ui/icons';

const day = (ms: number) => new Date(ms).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });

/** Account e dati: come collegare un assistente, quali collegamenti sono attivi e come toglierli. */
export function AssistantsPanel({ grants, onRevoke }: { grants: AssistantGrant[]; onRevoke: (id: string) => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(MCP_URL);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* l'indirizzo è scritto qui sopra e si può selezionare */
    }
  };
  const steps = [
    ['Claude', t('Apri Impostazioni, poi Connettori, e aggiungi un connettore personalizzato.')],
    ['ChatGPT', t('Dal sito chatgpt.com apri Plugins, tocca il più e scegli «Add custom MCP server». Se la voce non c’è, il tuo piano non lo permette ancora.')],
    ['Gemini', t('Da computer, sul sito gemini.google.com, apri Impostazioni, poi Connected Apps, e scegli «Add a custom app». Google lo permette solo ad alcuni account e Paesi: se la voce non c’è, non dipende da Ferro.')]
  ];
  return (
    <section className="space-y-3 border-t border-line pt-5">
      <h3 className="font-display text-lg font-semibold">{t('Collega Claude, ChatGPT o Gemini')}</h3>
      <p className="text-sm text-muted">{t('L’assistente può leggere i tuoi allenamenti e la scheda creata in Ferro, e preparare pasti, allenamenti e schede. Non vede mai la scheda e le misure del foglio del coach, né gli allenamenti fatti con quella scheda. Niente entra in Ferro senza la tua conferma.')}</p>
      {grants.length > 0 && (
        <ul className="space-y-2">
          {grants.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3">
              <div className="min-w-0">
                <p className="break-words font-semibold">{g.name}</p>
                <p className="text-sm text-muted">
                  {[t('Allenamenti e scheda'), g.health && t('dati sulla salute'), g.propose && t('proposte')].filter(Boolean).join(', ')}
                </p>
                <p className="text-sm text-faint">{t('Collegato il {d}', { d: day(g.at) })}</p>
              </div>
              <Button size="sm" variant="danger" icon={<Unlink className="h-4 w-4" />} onClick={() => window.confirm(t('Scollegare {nome}? Non potrà più leggere niente da Ferro. Quello che ha già letto resta nelle tue chat.', { nome: g.name })) && onRevoke(g.id)}>{t('Scollega')}</Button>
            </li>
          ))}
        </ul>
      )}
      <details className="text-[15px]" open={!grants.length}>
        <summary className="min-h-11 cursor-pointer py-2.5 text-muted">{t('Come si collega')}</summary>
        <p>{t('Aggiungi questo indirizzo all’assistente:')} <code className="select-all break-all rounded bg-ink px-1.5 py-0.5 font-mono text-sm">{MCP_URL}</code></p>
        <Button className="my-3" icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>{copied ? t('Copiato') : t('Copia l’indirizzo')}</Button>
        <dl className="space-y-2">
          {steps.map(([name, how]) => (
            <div key={name}>
              <dt className="font-semibold">{name}</dt>
              <dd className="text-muted">{how}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3">{t('Poi accedi a Ferro con questo stesso account e scegli che cosa può vedere.')}</p>
      </details>
    </section>
  );
}
