import { useEffect, useLayoutEffect, useRef } from 'react';
import { ArrowUp, Stop } from '@phosphor-icons/react';

const MAX_HEIGHT = 128;

export const ChatInput = ({ input, setInput, onSubmit, onAbort, loading }) => {
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Grow with the content up to MAX_HEIGHT, then scroll.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`;
  }, [input]);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit(e);
    }
  };

  return (
    <form onSubmit={onSubmit} className="shrink-0 px-4 pt-1 pb-4">
      <label htmlFor="booking-chat-message" className="sr-only">
        Ask the movie concierge
      </label>
      <div className="flex items-end gap-2 rounded-2xl border border-white/10 bg-zinc-900 p-1.5 pl-4 transition-colors focus-within:border-white/25">
        <textarea
          id="booking-chat-message"
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={1000}
          rows={1}
          placeholder={loading ? 'Concierge is replying…' : 'Ask about movies, showtimes or seats'}
          className="min-h-9 flex-1 resize-none bg-transparent py-2 text-sm leading-5 text-white outline-none placeholder:text-zinc-500 focus-visible:outline-none"
        />

        {loading ? (
          <button
            type="button"
            onClick={onAbort}
            aria-label="Stop generation"
            title="Stop"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-zinc-950 transition-transform active:scale-[0.94]"
          >
            <Stop weight="fill" className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message"
            className="btn-primary h-9 w-9 shrink-0 disabled:bg-zinc-800 disabled:text-zinc-500 disabled:opacity-100 disabled:hover:bg-zinc-800"
          >
            <ArrowUp weight="bold" className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="mt-2 hidden text-center text-[11px] text-zinc-600 sm:block">
        Enter to send, Shift + Enter for a new line
      </p>
    </form>
  );
};

export default ChatInput;
