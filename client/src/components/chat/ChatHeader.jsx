import { NotePencil, Sparkle, X } from '@phosphor-icons/react';

const iconButton =
  'grid h-9 w-9 place-items-center rounded-full text-zinc-400 transition-colors hover:bg-white/10 hover:text-white';

export const ChatHeader = ({ onStartNewChat, onClose, canReset = true }) => (
  <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-white/5 px-4">
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
        <Sparkle weight="fill" className="h-4.5 w-4.5" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h2 id="booking-assistant-title" className="truncate text-sm font-semibold text-white">
          QuickShow Concierge
        </h2>
        <p className="truncate text-xs text-zinc-500">Find a movie, pick a show, book seats</p>
      </div>
    </div>
    <div className="flex items-center">
      {canReset && (
        <button
          type="button"
          onClick={onStartNewChat}
          aria-label="Start new chat"
          title="New chat"
          className={iconButton}
        >
          <NotePencil className="h-4.5 w-4.5" aria-hidden="true" />
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="Close booking assistant" className={iconButton}>
        <X className="h-4.5 w-4.5" aria-hidden="true" />
      </button>
    </div>
  </header>
);

export default ChatHeader;
