import { BOOKING_STEPS, STEP_METADATA } from '../agent/constants.js';

/**
 * Slim segmented progress: one bar per booking step, label underneath.
 *
 * @param {{
 *   currentStep?: import('../agent/types').BookingStep,
 *   completedSteps?: import('../agent/types').BookingStep[],
 *   className?: string
 * }} props
 */
export const BookingProgress = ({ currentStep = 'discover', completedSteps = [], className = '' }) => {
  const completedSet = new Set(completedSteps);

  return (
    <nav aria-label="Booking progress" className={`shrink-0 border-b border-white/5 px-4 py-3 ${className}`}>
      <ol className="grid grid-cols-5 gap-1.5">
        {BOOKING_STEPS.map((stepKey) => {
          const meta = STEP_METADATA[stepKey];
          const isCompleted = completedSet.has(stepKey);
          const isActive = currentStep === stepKey;
          const state = isCompleted ? 'completed' : isActive ? 'current step' : 'upcoming';

          return (
            <li key={stepKey} aria-current={isActive ? 'step' : undefined} className="min-w-0">
              <span
                aria-hidden="true"
                className={`block h-1 rounded-full transition-colors duration-300 ${
                  isCompleted ? 'bg-primary/60' : isActive ? 'bg-primary' : 'bg-white/10'
                }`}
              />
              <span
                className={`mt-1.5 block truncate text-[11px] ${
                  isActive ? 'font-medium text-white' : isCompleted ? 'text-zinc-400' : 'text-zinc-600'
                }`}
              >
                {meta.shortLabel}
                <span className="sr-only">, {state}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

export default BookingProgress;
