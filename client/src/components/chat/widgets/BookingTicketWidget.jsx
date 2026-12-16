import { ArrowRight, CircleNotch, MapPin } from '@phosphor-icons/react';

const formatShowDateTime = (startsAt) => {
  if (!startsAt) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(startsAt));
  } catch {
    return startsAt;
  }
};

export const BookingTicketWidget = ({ summary, user, paying, onProceedToPayment }) => {
  if (!summary) return null;
  const count = summary.ticketCount ?? summary.seats?.length ?? 0;

  return (
    <section aria-label="Booking summary" className="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-zinc-900">
      <div className="flex gap-3 p-4">
        {summary.movie?.poster && (
          <img src={summary.movie.poster} alt="" className="h-20 w-14 shrink-0 rounded-lg object-cover" />
        )}
        <div className="min-w-0">
          <p className="text-xs font-medium text-zinc-500">Booking summary</p>
          <h4 className="mt-0.5 truncate text-base font-semibold text-white">{summary.movie?.title}</h4>
          <p className="mt-1 text-sm text-zinc-300">{formatShowDateTime(summary.show?.startsAt)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-500">
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            {summary.venue || 'QuickShow Cinema'}
          </p>
        </div>
      </div>

      {/* Ticket perforation: notches match the panel background. */}
      <div aria-hidden="true" className="relative h-px">
        <span className="absolute inset-x-4 top-0 border-t border-dashed border-white/15" />
        <span className="absolute top-1/2 -left-2 h-4 w-4 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950" />
        <span className="absolute top-1/2 -right-2 h-4 w-4 -translate-y-1/2 rounded-full border border-white/10 bg-zinc-950" />
      </div>

      <div className="p-4">
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-zinc-500">
              {count} {count === 1 ? 'seat' : 'seats'}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {summary.seats?.map((seat) => (
                <span key={seat} className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-semibold text-white">
                  {seat}
                </span>
              ))}
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-zinc-500">Total</p>
            <p className="text-lg font-semibold text-white">₹{summary.amount}</p>
          </div>
        </div>

        <button
          type="button"
          disabled={paying}
          onClick={() => onProceedToPayment(summary)}
          className="btn-primary mt-4 h-11 w-full text-sm"
        >
          {paying ? (
            <>
              <CircleNotch className="h-4 w-4 animate-spin" aria-hidden="true" />
              Opening payment…
            </>
          ) : user ? (
            <>
              Proceed to checkout
              <ArrowRight weight="bold" className="h-4 w-4" aria-hidden="true" />
            </>
          ) : (
            'Log in to check out'
          )}
        </button>
      </div>
    </section>
  );
};

export default BookingTicketWidget;
