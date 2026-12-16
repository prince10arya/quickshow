import { useEffect, useRef } from 'react';
import { Sparkle } from '@phosphor-icons/react';
import BookingTicketWidget from './widgets/BookingTicketWidget';
import GenreChipsWidget from './widgets/GenreChipsWidget';
import MovieGridWidget from './widgets/MovieGridWidget';
import MyBookingsWidget from './widgets/MyBookingsWidget';
import SeatPickerWidget from './widgets/SeatPickerWidget';
import ShowtimesWidget from './widgets/ShowtimesWidget';
import ToolThinkingWidget from './widgets/ToolThinkingWidget';
import AgentThinking from './AgentThinking/AgentThinking';
import QuickPrompts from './QuickPrompts';
import ChatMessageMarkdown from './ChatMessageMarkdown';

const AssistantMark = () => (
  <span
    aria-hidden="true"
    className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"
  >
    <Sparkle weight="fill" className="h-3.5 w-3.5" />
  </span>
);

const TypingDots = () => (
  <span className="inline-flex h-5 items-center gap-1" aria-label="Concierge is typing">
    {[0, 160, 320].map((delay) => (
      <span
        key={delay}
        className="h-1.5 w-1.5 rounded-full bg-zinc-400 motion-safe:animate-[chat-dot_1.2s_ease-in-out_infinite]"
        style={{ animationDelay: `${delay}ms` }}
      />
    ))}
  </span>
);

const Welcome = ({ onSelectPrompt }) => (
  <div className="flex flex-col gap-6 pt-4">
    <div>
      <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/15 text-primary">
        <Sparkle weight="fill" className="h-5 w-5" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-xl font-semibold tracking-tight text-white">What do you feel like watching?</h3>
      <p className="mt-1.5 max-w-[34ch] text-sm leading-relaxed text-zinc-400">
        Ask what’s playing, compare showtimes, or book seats without leaving this chat.
      </p>
    </div>

    <QuickPrompts onSelectPrompt={onSelectPrompt} />

    <div>
      <p className="mb-2.5 text-xs font-medium text-zinc-500">Browse by genre</p>
      <GenreChipsWidget onSelectGenre={(genre) => onSelectPrompt(`Show me ${genre} movies`)} />
    </div>
  </div>
);

export const ChatMessageList = ({
  messages,
  activeTool,
  thinkingSteps = [],
  loading,
  user,
  paying,
  onProceedToPayment,
  onSelectPrompt,
}) => {
  const bottomRef = useRef(null);

  // Keep the newest content in view; jump instantly while tokens stream in.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: loading ? 'auto' : 'smooth', block: 'end' });
  }, [messages, activeTool, loading, thinkingSteps]);

  const showSteps = loading && thinkingSteps.length > 0;
  const showTool = !showSteps && Boolean(activeTool);
  const liveSteps = loading ? thinkingSteps : [];

  const renderWidget = (widget, key) => {
    switch (widget.type) {
      case 'movie_grid':
        return <MovieGridWidget key={key} widget={widget} onSelectPrompt={onSelectPrompt} />;
      case 'showtimes':
        return <ShowtimesWidget key={key} widget={widget} onSelectPrompt={onSelectPrompt} />;
      case 'my_bookings':
        return <MyBookingsWidget key={key} widget={widget} />;
      case 'seat_picker':
        return <SeatPickerWidget key={key} widget={widget} onSelectPrompt={onSelectPrompt} />;
      default:
        if (widget.type === 'booking_summary' || widget.bookingSummary) {
          return (
            <BookingTicketWidget
              key={key}
              summary={widget.bookingSummary}
              user={user}
              paying={paying}
              onProceedToPayment={onProceedToPayment}
            />
          );
        }
        return null;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5" aria-live="polite">
      {!messages.length && <Welcome onSelectPrompt={onSelectPrompt} />}

      <div className="flex flex-col gap-5">
        {messages.map((message, index) => {
          const isLast = index === messages.length - 1;

          if (message.role === 'user') {
            return (
              <div
                key={`user-${index}`}
                className="flex justify-end motion-safe:animate-[chat-msg-in_200ms_var(--ease-out-strong)_both]"
              >
                <p className="max-w-[85%] rounded-2xl rounded-br-md bg-zinc-800 px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-white">
                  {message.content}
                </p>
              </div>
            );
          }

          const hasLegacySummary =
            message.bookingSummary && !message.widgets?.some((w) => w.type === 'booking_summary');
          const waitingForText = message.isStreaming && !message.content;
          // Steps belong to their message and stay above its content for its whole life.
          const steps = message.steps?.length ? message.steps : isLast ? liveSteps : [];
          const hasSteps = steps.length > 0;

          return (
            <div key={`assistant-${index}`} className="flex gap-2.5">
              <AssistantMark />
              <div className="flex min-w-0 flex-1 flex-col gap-3 text-sm">
                {hasSteps ? (
                  <AgentThinking steps={steps} running={Boolean(message.isStreaming)} />
                ) : (
                  isLast && showTool && <ToolThinkingWidget toolName={activeTool.name} />
                )}
                {message.content && <ChatMessageMarkdown content={message.content} />}
                {waitingForText && !hasSteps && !(isLast && showTool) && <TypingDots />}

                {message.widgets?.map((widget, wIdx) => renderWidget(widget, `widget-${wIdx}`))}

                {hasLegacySummary && (
                  <BookingTicketWidget
                    summary={message.bookingSummary}
                    user={user}
                    paying={paying}
                    onProceedToPayment={onProceedToPayment}
                  />
                )}
              </div>
            </div>
          );
        })}

        {/* The agent can start working before an assistant message exists. */}
        {messages.at(-1)?.role === 'user' && (showSteps || showTool || loading) && (
          <div className="flex gap-2.5">
            <AssistantMark />
            <div className="flex-1 pt-1">
              {showSteps ? (
                <AgentThinking steps={thinkingSteps} running />
              ) : showTool ? (
                <ToolThinkingWidget toolName={activeTool.name} />
              ) : (
                <TypingDots />
              )}
            </div>
          </div>
        )}
      </div>

      <div ref={bottomRef} />
    </div>
  );
};

export default ChatMessageList;
