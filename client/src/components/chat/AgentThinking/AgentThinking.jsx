import { useId, useState } from 'react';
import { CaretRight, Check, CircleNotch, X } from '@phosphor-icons/react';
import { summarizeThinkingSteps } from '../agent/activityUtils.js';

/**
 * Process steps for one assistant turn. Always rendered ABOVE the answer.
 * Running: live list, expanded. Finished: collapses into a quiet summary line
 * that can be expanded again. The header never moves; only the list collapses,
 * using a grid-rows transition (no height animation).
 *
 * @param {{
 *   steps?: { id: string, label: string, status: 'active' | 'completed' | 'error' }[],
 *   running?: boolean,
 *   className?: string
 * }} props
 */
export const AgentThinking = ({ steps = [], running = false, className = '' }) => {
  // A manual toggle only applies to the phase (running / finished) it was made in.
  const [override, setOverride] = useState(null);
  const listId = useId();
  const [everRan, setEverRan] = useState(running);
  if (running && !everRan) setEverRan(true);

  const summary = summarizeThinkingSteps(steps);
  const visible = running || summary.count > 0;
  if (!steps.length || (!visible && !everRan)) return null;

  const open = visible && (override && override.running === running ? override.value : running);

  return (
    <div
      className={`grid transition-[grid-template-rows,margin,opacity] duration-200 ease-out motion-reduce:transition-none ${
        visible ? 'grid-rows-[1fr] opacity-100' : '-mb-3 grid-rows-[0fr] opacity-0'
      } ${className}`}
      aria-hidden={visible ? undefined : true}
      inert={!visible}
    >
      <div className="min-h-0 overflow-hidden">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOverride({ running, value: !open })}
          className="-ml-1 flex min-h-6 items-center gap-1 rounded-md px-1 text-xs text-zinc-500 transition-colors hover:text-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <CaretRight
            weight="bold"
            aria-hidden="true"
            className={`h-3 w-3 shrink-0 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
          />
          <span>{running ? 'Working on it' : summary.label}</span>
        </button>

        <div
          className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
          }`}
          inert={!open}
        >
          <div className="min-h-0 overflow-hidden">
            <ol
              id={listId}
              role={running ? 'status' : undefined}
              aria-live={running ? 'polite' : undefined}
              className="ml-[7px] mt-1 space-y-1.5 border-l border-zinc-800 pl-3"
            >
              {steps.map((step) => {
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
                      <CircleNotch className="h-3.5 w-3.5 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />
                    ) : isError ? (
                      <X weight="bold" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Check weight="bold" className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{isActive ? step.label : step.label.replace(/\.{3}$/, '')}</span>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AgentThinking;
