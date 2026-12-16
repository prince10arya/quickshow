import { useRef, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { useAppContext } from '../../context/AppContext';
import ChatHeader from './ChatHeader';
import ChatInput from './ChatInput';
import ChatMessageList from './ChatMessageList';
import BookingProgress from './BookingProgress/BookingProgress';
import { useChatStream } from './hooks/useChatStream';

export const BookingAssistant = ({ onClose }) => {
  const { axios, navigate, user } = useAppContext();
  const {
    messages,
    loading,
    error,
    activeTool,
    sendMessage,
    abortStream,
    startNewChat,
    thinkingSteps,
    currentStep,
    completedSteps,
  } = useChatStream();

  const [input, setInput] = useState('');
  const [paying, setPaying] = useState(false);
  const [actionError, setActionError] = useState('');
  const panelRef = useRef(null);

  const send = (text) => {
    if (!text || loading) return;
    setInput('');
    setActionError('');
    sendMessage(text);
  };

  const handleSubmit = (e) => {
    e?.preventDefault?.();
    send(input.trim());
  };

  const proceedToPayment = async (summary) => {
    if (!user) {
      navigate('/login');
      return;
    }
    setPaying(true);
    setActionError('');
    try {
      const { data } = await axios.post('/api/bookings/create', {
        showId: summary.show.id,
        selectedSeats: summary.seats,
      });
      if (!data.success) throw new Error(data.message || 'Could not create the booking.');
      window.location.href = data.url;
    } catch (requestError) {
      setActionError(
        requestError.response?.data?.message ||
          requestError.message ||
          'Those seats are no longer available. Please choose another slot.'
      );
      setPaying(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') return onClose();
    if (event.key !== 'Tab') return;
    const focusable = panelRef.current?.querySelectorAll('button:not(:disabled), textarea, [href]');
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const displayedError = actionError || error;
  const hasConversation = messages.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end sm:p-3" role="presentation">
      {/* Scrim: click to close; the page stays visible behind the panel on desktop. */}
      <div aria-hidden="true" onClick={onClose} className="absolute inset-0 bg-zinc-950/60 sm:bg-zinc-950/40" />

      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-assistant-title"
        onKeyDown={handleKeyDown}
        className="relative flex h-dvh w-full flex-col overflow-hidden bg-zinc-950 sm:h-full sm:max-w-[440px] sm:rounded-2xl sm:border sm:border-white/10 sm:shadow-2xl sm:shadow-black/60 motion-safe:animate-[chat-panel-in_320ms_var(--ease-out-strong)_both]"
      >
        <ChatHeader onStartNewChat={startNewChat} onClose={onClose} canReset={hasConversation} />

        {hasConversation && <BookingProgress currentStep={currentStep} completedSteps={completedSteps} />}

        <ChatMessageList
          messages={messages}
          activeTool={activeTool}
          thinkingSteps={thinkingSteps}
          loading={loading}
          user={user}
          paying={paying}
          onProceedToPayment={proceedToPayment}
          onSelectPrompt={send}
        />

        {displayedError && (
          <p
            role="alert"
            className="mx-4 mb-2 flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs leading-relaxed text-rose-100"
          >
            <WarningCircle weight="fill" className="mt-px h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            {displayedError}
          </p>
        )}

        <ChatInput
          input={input}
          setInput={setInput}
          onSubmit={handleSubmit}
          onAbort={abortStream}
          loading={loading}
        />
      </section>
    </div>
  );
};

export default BookingAssistant;
