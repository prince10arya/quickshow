import { ArrowUpRight, CalendarBlank, FilmSlate, Star } from '@phosphor-icons/react';

const SUGGESTIONS = [
  { icon: FilmSlate, text: 'What movies are playing today?' },
  { icon: Star, text: 'What are the top rated movies?' },
  { icon: CalendarBlank, text: 'Check showtimes for tonight' },
];

export const QuickPrompts = ({ onSelectPrompt }) => (
  <ul className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
    {SUGGESTIONS.map((item) => {
      const Icon = item.icon;
      const text = item.text;
      return (
      <li key={text}>
        <button
          type="button"
          onClick={() => onSelectPrompt(text)}
          className="group flex w-full items-center gap-3 px-3.5 py-3 text-left text-sm text-zinc-300 transition-colors hover:bg-white/5 hover:text-white"
        >
          <Icon className="h-4 w-4 shrink-0 text-zinc-500 group-hover:text-primary" aria-hidden="true" />
          <span className="flex-1 truncate">{text}</span>
          <ArrowUpRight
            className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-zinc-300"
            aria-hidden="true"
          />
        </button>
      </li>
      );
    })}
  </ul>
);

export default QuickPrompts;
