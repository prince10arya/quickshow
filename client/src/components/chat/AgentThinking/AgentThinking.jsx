import { Check, CircleNotch, X } from '@phosphor-icons/react';

/**
 * In-feed trail of what the agent is doing right now.
 *
 * @param {{
 *   thinkingSteps?: { id: string, label: string, status: 'active' | 'completed' | 'error' }[],
 *   loading?: boolean,
 *   className?: string
 * }} props
 */
export const AgentThinking = ({ thinkingSteps = [], loading = false, className = '' }) => {
  if (!loading || !thinkingSteps.length) return null;

  return (
    <ol role="status" aria-live="polite" className={`space-y-1.5 ${className}`}>
      {thinkingSteps.map((step) => {
        const isActive = step.status === 'active';
        const isError = step.status === 'error';
        return (
          <li
            key={step.id}
            className={`flex items-center gap-2 text-xs motion-safe:animate-[chat-msg-in_200ms_var(--ease-out-strong)_both] ${
              isActive ? 'text-zinc-200' : isError ? 'text-rose-300' : 'text-zinc-500'
            }`}
          >
            {isActive ? (
              <CircleNotch className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" aria-hidden="true" />
            ) : isError ? (
              <X weight="bold" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Check weight="bold" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
};

export default AgentThinking;
