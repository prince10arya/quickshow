import { CheckCircle, Clock, FilmSlate, HourglassMedium } from '@phosphor-icons/react';
import { describeShowTiming, formatShowMoment } from '../agent/bookingTiming';

const TIMING_TONE = {
  soon: 'bg-primary/15 text-primary',
  upcoming: 'bg-white/10 text-zinc-200',
  past: 'bg-white/5 text-zinc-500',
};

const payByTime = (payBy) => (payBy ? formatShowMoment(payBy).time : '');

const StatusChip = ({ booking }) =>
  booking.status === 'CONFIRMED' ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-zinc-200">
      <CheckCircle weight="fill" className="h-3.5 w-3.5" aria-hidden="true" />
      Confirmed
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 px-2 py-0.5 text-[11px] font-medium text-primary">
      <HourglassMedium className="h-3.5 w-3.5" aria-hidden="true" />
      {booking.payBy ? `Pay by ${payByTime(booking.payBy)}` : 'Payment pending'}
    </span>
  );

const Ticket = ({ booking, now }) => {
  const { movie } = booking;
  const timing = describeShowTiming(booking.startsAt, now);
  const moment = formatShowMoment(booking.startsAt);
  const past = timing?.state === 'past';
  const seatCount = booking.seats?.length ?? booking.ticketCount ?? 0;
  const meta = [...(movie.genres || []), movie.runtime].filter(Boolean).join(' · ');

  return (
    <li>
      <article
        aria-label={`${movie.title}, ${moment.date} at ${moment.time}`}
        className={`overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 ${past ? 'opacity-70' : ''}`}
      >
        <div className="flex gap-3 p-3">
          <div className="aspect-[2/3] w-12 shrink-0 overflow-hidden rounded-lg bg-zinc-800">
            {movie.poster ? (
              <img src={movie.poster} alt="" loading="lazy" className="h-full w-full object-cover" />
            ) : (
              <span className="grid h-full place-items-center text-zinc-600">
                <FilmSlate className="h-5 w-5" aria-hidden="true" />
              </span>
            )}
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
            <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
              <h4 className="line-clamp-2 min-w-[8rem] flex-1 text-sm leading-snug font-semibold text-white">{movie.title}</h4>
              <StatusChip booking={booking} />
            </div>
            {meta && <p className="truncate text-xs text-zinc-400">{meta}</p>}
          </div>
        </div>

        {/* Ticket perforation: notches match the panel background. */}
        <div aria-hidden="true" className="relative h-px">
          <span className="absolute inset-x-4 top-0 border-t border-dashed border-white/15" />
          <span className="absolute top-1/2 -left-2 h-4 w-4 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950" />
          <span className="absolute top-1/2 -right-2 h-4 w-4 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950" />
        </div>

        <div className="flex items-end justify-between gap-3 p-3 pt-4">
          <div className="shrink-0">
            {timing && (
              <span className={`mb-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${TIMING_TONE[timing.state]}`}>
                <Clock className="h-3 w-3" aria-hidden="true" />
                {timing.label}
              </span>
            )}
            <time dateTime={booking.startsAt} className="block">
              <span className="block text-xs text-zinc-400">{moment.date}</span>
              <span className="block text-2xl leading-tight font-semibold whitespace-nowrap text-white tabular-nums">{moment.time}</span>
            </time>
          </div>

          <div className="flex min-w-0 flex-col items-end gap-1.5">
            <ul className="flex flex-wrap justify-end gap-1.5" aria-label={`${seatCount} ${seatCount === 1 ? 'seat' : 'seats'}`}>
              {(booking.seats || []).map((seat) => (
                <li key={seat} className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-white">
                  {seat}
                </li>
              ))}
            </ul>
            <p className="text-xs whitespace-nowrap text-zinc-400">
              {seatCount} {seatCount === 1 ? 'ticket' : 'tickets'} · ₹{booking.amount}
            </p>
          </div>
        </div>
      </article>
    </li>
  );
};

/**
 * Generative UI card stack for the user's bookings: one ticket per booking with the show date, time and a
 * relative "when". Maps MCP get_my_bookings output.
 *
 * @param {{ widget: { bookings: Array<Record<string, any>> } }} props
 */
export const MyBookingsWidget = ({ widget }) => {
  const bookings = widget?.bookings || [];
  if (!bookings.length) return null;

  const now = Date.now();
  const allUpcoming = bookings.every((booking) => booking.isUpcoming);

  return (
    <section aria-label="Your bookings" className="w-full">
      <h4 className="mb-2.5 flex items-baseline justify-between text-sm font-medium text-white">
        {allUpcoming ? 'Your upcoming shows' : 'Your bookings'}
        <span className="text-xs font-normal text-zinc-500">
          {bookings.length} {bookings.length === 1 ? 'booking' : 'bookings'}
        </span>
      </h4>
      <ul className="flex flex-col gap-3">
        {bookings.map((booking) => (
          <Ticket key={booking.bookingId} booking={booking} now={now} />
        ))}
      </ul>
    </section>
  );
};

export default MyBookingsWidget;
