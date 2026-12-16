import { useState, useMemo, useEffect } from 'react';
import { ArrowCounterClockwise, Check, WarningCircle } from '@phosphor-icons/react';
import { useAppContext } from '../../../context/AppContext';

const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const LEFT_COLS = [1, 2, 3, 4];
const RIGHT_COLS = [5, 6, 7, 8, 9];
const MAX_SEATS = 5;

const sortSeats = (a, b) => (a[0] !== b[0] ? a[0].localeCompare(b[0]) : Number(a.slice(1)) - Number(b.slice(1)));

const Legend = ({ className, label }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={`h-3 w-3 rounded-[3px] ${className}`} aria-hidden="true" />
    {label}
  </span>
);

/**
 * Generative UI compact seat picker: live availability, multi-seat selection,
 * and a confirm action that hands the selection back to the agent.
 *
 * @param {{
 *   widget: {
 *     showId: string,
 *     movieTitle?: string,
 *     selectedSeats?: string[],
 *     seats?: string[],
 *     pricePerTicket?: number,
 *     occupiedSeats?: string[],
 *     date?: string,
 *     time?: string,
 *   },
 *   onSelectPrompt: (prompt: string) => void
 * }} props
 */
export const SeatPickerWidget = ({ widget, onSelectPrompt }) => {
  const { axios } = useAppContext();
  const showId = widget?.showId || '';
  const movieTitle = widget?.movieTitle || 'Choose your seats';
  const pricePerTicket = Number(widget?.pricePerTicket) || 250;
  const showDate = widget?.date || '';
  const showTime = widget?.time || '';

  const initialSeats = useMemo(() => {
    const raw = widget?.selectedSeats || widget?.seats || [];
    return Array.isArray(raw) ? raw.map(String) : [];
  }, [widget]);

  const [selectedSeats, setSelectedSeats] = useState(initialSeats);
  const [occupiedList, setOccupiedList] = useState(
    Array.isArray(widget?.occupiedSeats) ? widget.occupiedSeats : []
  );
  const [confirmed, setConfirmed] = useState(false);
  const [alertMsg, setAlertMsg] = useState('');

  // Fetch occupancy when the tool did not include it.
  useEffect(() => {
    if (!showId) return;
    if (widget?.occupiedSeats && widget.occupiedSeats.length > 0) return;

    let isMounted = true;
    axios
      .get(`/api/bookings/seats/${showId}`)
      .then(({ data }) => {
        if (isMounted && data?.success && Array.isArray(data.occupiedSeats)) {
          setOccupiedList(data.occupiedSeats);
        }
      })
      .catch((err) => {
        console.warn('[SeatPickerWidget] Failed to fetch occupied seats:', err?.message);
      });

    return () => {
      isMounted = false;
    };
  }, [showId, widget?.occupiedSeats, axios]);

  const occupiedSet = useMemo(() => new Set(occupiedList), [occupiedList]);

  const handleSeatClick = (seatId) => {
    if (confirmed || occupiedSet.has(seatId)) return;
    setAlertMsg('');
    setSelectedSeats((prev) => {
      if (prev.includes(seatId)) return prev.filter((s) => s !== seatId);
      if (prev.length >= MAX_SEATS) {
        setAlertMsg(`You can select up to ${MAX_SEATS} seats.`);
        return prev;
      }
      return [...prev, seatId].sort(sortSeats);
    });
  };

  const handleReset = () => {
    setSelectedSeats([]);
    setAlertMsg('');
    setConfirmed(false);
  };

  const handleConfirm = () => {
    if (!selectedSeats.length || confirmed) return;
    setConfirmed(true);
    onSelectPrompt(`Confirm seats ${selectedSeats.join(', ')} for show ${showId}`);
  };

  const totalAmount = selectedSeats.length * pricePerTicket;

  const renderSeat = (row, col) => {
    const seatId = `${row}${col}`;
    const isOccupied = occupiedSet.has(seatId);
    const isSelected = selectedSeats.includes(seatId);
    return (
      <button
        key={seatId}
        type="button"
        onClick={() => handleSeatClick(seatId)}
        disabled={isOccupied || confirmed}
        aria-pressed={isSelected}
        aria-label={`Seat ${seatId}${isOccupied ? ', occupied' : ''}`}
        className={`grid h-6 w-6 place-items-center rounded-md text-[10px] font-medium transition-colors ${
          isOccupied
            ? 'cursor-not-allowed bg-zinc-800 text-zinc-600'
            : isSelected
              ? 'bg-primary text-white'
              : 'border border-white/15 text-zinc-400 hover:border-primary hover:text-white disabled:hover:border-white/15'
        }`}
      >
        {col}
      </button>
    );
  };

  return (
    <section
      aria-label={`Seats for ${movieTitle}`}
      className="w-full rounded-2xl border border-white/10 bg-zinc-900/60 p-4 motion-safe:animate-[chat-msg-in_240ms_var(--ease-out-strong)_both]"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-white">{movieTitle}</h4>
          {(showDate || showTime) && (
            <p className="mt-0.5 text-xs text-zinc-400">{[showDate, showTime].filter(Boolean).join(', ')}</p>
          )}
        </div>
        <p className="shrink-0 text-xs text-zinc-400">
          <span className="font-semibold text-white">₹{pricePerTicket}</span> per seat
        </p>
      </header>

      {/* Screen */}
      <div className="mt-5 flex flex-col items-center" aria-hidden="true">
        <span className="h-1 w-3/4 rounded-full bg-gradient-to-r from-transparent via-white/40 to-transparent" />
        <span className="mt-1.5 text-[10px] text-zinc-500">Screen</span>
      </div>

      <div className="mt-3 overflow-x-auto">
        <div className="mx-auto flex w-max flex-col gap-1 select-none">
          {ROWS.map((row) => (
            <div key={row} className="flex items-center gap-1">
              <span className="w-3 text-center text-[10px] text-zinc-600">{row}</span>
              <div className="flex gap-1">{LEFT_COLS.map((col) => renderSeat(row, col))}</div>
              <span className="w-3" aria-hidden="true" />
              <div className="flex gap-1">{RIGHT_COLS.map((col) => renderSeat(row, col))}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-4 flex items-center justify-center gap-4 text-[11px] text-zinc-400">
        <Legend className="border border-white/15" label="Available" />
        <Legend className="bg-primary" label="Selected" />
        <Legend className="bg-zinc-800" label="Occupied" />
      </div>

      {alertMsg && (
        <p role="alert" className="mt-3 flex items-center gap-1.5 text-xs text-amber-200">
          <WarningCircle weight="fill" className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
          {alertMsg}
        </p>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/5 pt-3">
        <div className="min-w-0 text-xs text-zinc-400">
          {selectedSeats.length ? (
            <>
              <span className="text-white">{selectedSeats.join(', ')}</span>
              <span className="mx-1.5 text-zinc-600">|</span>₹{totalAmount}
            </>
          ) : (
            `Select up to ${MAX_SEATS} seats`
          )}
        </div>
        {selectedSeats.length > 0 && !confirmed && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex shrink-0 items-center gap-1 text-xs text-zinc-400 transition-colors hover:text-white"
          >
            <ArrowCounterClockwise className="h-3.5 w-3.5" aria-hidden="true" />
            Clear
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={handleConfirm}
        disabled={selectedSeats.length === 0 || confirmed}
        className={`mt-3 h-10 w-full text-sm ${
          confirmed
            ? 'inline-flex items-center justify-center gap-2 rounded-full bg-white/10 font-medium text-zinc-300'
            : 'btn-primary'
        }`}
      >
        {confirmed ? (
          <>
            <Check weight="bold" className="h-4 w-4" aria-hidden="true" />
            Seats sent, preparing your booking
          </>
        ) : selectedSeats.length ? (
          `Confirm ${selectedSeats.length} ${selectedSeats.length === 1 ? 'seat' : 'seats'}`
        ) : (
          'Confirm seats'
        )}
      </button>
    </section>
  );
};

export default SeatPickerWidget;
