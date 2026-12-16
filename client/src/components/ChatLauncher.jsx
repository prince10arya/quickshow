import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Sparkle } from '@phosphor-icons/react';

const BookingAssistant = lazy(() => import('./chat/BookingAssistant'));

const ChatLauncher = () => {
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const launcherRef = useRef(null);

  // Return focus to the launcher when the panel closes.
  useEffect(() => {
    if (!open && hasOpened) launcherRef.current?.focus();
  }, [open, hasOpened]);

  const handleOpen = () => {
    setHasOpened(true);
    setOpen(true);
  };

  return (
    <>
      {!open && (
        <button
          ref={launcherRef}
          type="button"
          aria-label="Open AI Movie Concierge"
          aria-expanded={open}
          onClick={handleOpen}
          className="btn-primary fixed right-5 bottom-5 z-40 h-12 pr-5 pl-4 text-sm shadow-lg shadow-black/40"
        >
          <Sparkle weight="fill" className="h-4.5 w-4.5" aria-hidden="true" />
          Ask QuickShow
        </button>
      )}

      {hasOpened && (
        <div className={open ? 'contents' : 'hidden'} aria-hidden={!open}>
          <Suspense fallback={null}>
            <BookingAssistant onClose={() => setOpen(false)} />
          </Suspense>
        </div>
      )}
    </>
  );
};

export default ChatLauncher;
