import { CircleNotch } from '@phosphor-icons/react';

const TOOL_LABELS = {
  list_all_movies: 'Browsing what’s playing…',
  list_movies_by_genre: 'Filtering movies by genre…',
  get_movie_details: 'Loading synopsis and cast…',
  search_upcoming_shows: 'Checking upcoming showtimes…',
  check_show_availability: 'Checking seat availability…',
  suggest_contiguous_seats: 'Finding seats together…',
  prepare_booking_summary: 'Preparing your booking…',
};

export const ToolThinkingWidget = ({ toolName }) => (
  <p role="status" className="flex items-center gap-2 text-xs text-zinc-300">
    <CircleNotch className="h-3.5 w-3.5 animate-spin text-primary" aria-hidden="true" />
    {TOOL_LABELS[toolName] || 'Thinking…'}
  </p>
);

export default ToolThinkingWidget;
