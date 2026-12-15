import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Film, Check, RotateCcw, AlertCircle, Ticket } from 'lucide-react';
import { useAppContext } from '../../../context/AppContext';

const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const LEFT_COLS = [1, 2, 3, 4];
const RIGHT_COLS = [5, 6, 7, 8, 9];
const MAX_SEATS = 5;

/**
 * Generative UI Compact Seat Picker Widget
 * Renders an interactive cinema layout with screen arc, live availability,
 * multi-seat selection, and instant confirmation for QuickShow AI chat.
 *
 * @param {{
 *   widget: {
 *     showId: string,
 *     movieTitle?: string,
 *     selectedSeats?: string[],
 *     seats?: string[],
 *     ticketCount?: number,
 *     pricePerTicket?: number,
 *     totalAmount?: number,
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
  const movieTitle = widget?.movieTitle || 'Movie Show';
  const pricePerTicket = Number(widget?.pricePerTicket) || 250;
  const showDate = widget?.date || '';
  const showTime = widget?.time || '';

  // Initial suggested seats from tool if any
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

  // Fallback fetch if occupiedSeats not present in widget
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
    if (confirmed) return;
    if (occupiedSet.has(seatId)) return;

    setAlertMsg('');
    setSelectedSeats((prev) => {
      if (prev.includes(seatId)) {
        return prev.filter((s) => s !== seatId);
      }
      if (prev.length >= MAX_SEATS) {
        setAlertMsg(`You can select up to ${MAX_SEATS} seats.`);
        return prev;
      }
      // Keep seats sorted naturally by row and number
      const next = [...prev, seatId].sort((a, b) => {
        if (a[0] !== b[0]) return a[0].localeCompare(b[0]);
        return Number(a.slice(1)) - Number(b.slice(1));
      });
      return next;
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
    const seatsStr = selectedSeats.join(', ');
    onSelectPrompt(
      `Confirm seats ${seatsStr} for show ${showId}`
    );
  };

  const totalAmount = selectedSeats.length * pricePerTicket;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="my-3 w-full max-w-sm sm:max-w-md overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-zinc-900/95 via-[#161218]/95 to-zinc-950/95 p-3.5 sm:p-4 text-zinc-100 shadow-2xl backdrop-blur-md"
    >
      {/* ── Widget Header ─────────────────────────────────────── */}
      <div className="flex items-start justify-between border-b border-white/10 pb-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Film className="h-3.5 w-3.5 text-primary" />
            <span className="truncate max-w-[200px] sm:max-w-[240px]">{movieTitle}</span>
          </div>
          {(showDate || showTime) && (
            <p className="text-[11px] text-zinc-400">
              {showDate} {showTime && `• ${showTime}`}
            </p>
          )}
        </div>

        <div className="text-right">
          <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-amber-300 border border-white/5">
            ₹{pricePerTicket}<span className="text-[9px] text-zinc-400">/seat</span>
          </span>
        </div>
      </div>

      {/* ── Cinema Screen Visualization ────────────────────────── */}
      <div className="relative mt-3 mb-2 flex flex-col items-center">
        {/* Curved Screen Glowing Arc */}
        <div className="relative w-44 sm:w-56 h-3 flex items-center justify-center">
          <svg
            className="w-full h-full overflow-visible"
            viewBox="0 0 200 12"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M 10 10 Q 100 2 190 10"
              stroke="url(#seat-screen-glow)"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <defs>
              <linearGradient id="seat-screen-glow" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f43f5e" stopOpacity="0" />
                <stop offset="30%" stopColor="#f43f5e" stopOpacity="0.7" />
                <stop offset="50%" stopColor="#fb7185" stopOpacity="1" />
                <stop offset="70%" stopColor="#f43f5e" stopOpacity="0.7" />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        {/* Projection Cone Light */}
        <div className="h-3 w-40 rounded-t-full bg-gradient-to-b from-primary/10 via-primary/5 to-transparent blur-xs pointer-events-none" />

        <span className="text-[9px] font-mono tracking-widest text-zinc-400 uppercase">
          Screen Side
        </span>
      </div>

      {/* ── Compact Seats Grid ─────────────────────────────────── */}
      <div className="my-2.5 flex flex-col items-center space-y-1 select-none">
        {ROWS.map((row) => (
          <div key={row} className="flex items-center gap-1 sm:gap-1.5">
            {/* Left Row Indicator */}
            <span className="w-3 text-center font-mono text-[9px] font-semibold text-zinc-400">
              {row}
            </span>

            {/* Left Block (Seats 1-4) */}
            <div className="flex gap-1">
              {LEFT_COLS.map((col) => {
                const seatId = `${row}${col}`;
                const isOccupied = occupiedSet.has(seatId);
                const isSelected = selectedSeats.includes(seatId);

                return (
                  <button
                    key={seatId}
                    type="button"
                    onClick={() => handleSeatClick(seatId)}
                    disabled={isOccupied || confirmed}
                    aria-label={`Seat ${seatId}, ${
                      isOccupied ? 'Occupied' : isSelected ? 'Selected' : 'Available'
                    }`}
                    className={`h-5 w-5 sm:h-5.5 sm:w-5.5 rounded-[4px] text-[9px] font-mono transition-all duration-150 flex items-center justify-center ${
                      isOccupied
                        ? 'bg-zinc-800/30 text-zinc-600 border border-white/5 cursor-not-allowed line-through'
                        : isSelected
                          ? 'bg-gradient-to-tr from-primary to-rose-600 text-white font-bold border border-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.5)] scale-105 active:scale-95 cursor-pointer'
                          : 'bg-zinc-800/70 hover:bg-zinc-700/80 border border-white/10 text-zinc-300 hover:border-primary/50 active:scale-95 cursor-pointer'
                    }`}
                  >
                    {col}
                  </button>
                );
              })}
            </div>

            {/* Center Aisle Spacer */}
            <div className="w-2.5 sm:w-3.5" aria-hidden="true" />

            {/* Right Block (Seats 5-9) */}
            <div className="flex gap-1">
              {RIGHT_COLS.map((col) => {
                const seatId = `${row}${col}`;
                const isOccupied = occupiedSet.has(seatId);
                const isSelected = selectedSeats.includes(seatId);

                return (
                  <button
                    key={seatId}
                    type="button"
                    onClick={() => handleSeatClick(seatId)}
                    disabled={isOccupied || confirmed}
                    aria-label={`Seat ${seatId}, ${
                      isOccupied ? 'Occupied' : isSelected ? 'Selected' : 'Available'
                    }`}
                    className={`h-5 w-5 sm:h-5.5 sm:w-5.5 rounded-[4px] text-[9px] font-mono transition-all duration-150 flex items-center justify-center ${
                      isOccupied
                        ? 'bg-zinc-800/30 text-zinc-600 border border-white/5 cursor-not-allowed line-through'
                        : isSelected
                          ? 'bg-gradient-to-tr from-primary to-rose-600 text-white font-bold border border-rose-300 shadow-[0_0_8px_rgba(244,63,94,0.5)] scale-105 active:scale-95 cursor-pointer'
                          : 'bg-zinc-800/70 hover:bg-zinc-700/80 border border-white/10 text-zinc-300 hover:border-primary/50 active:scale-95 cursor-pointer'
                    }`}
                  >
                    {col}
                  </button>
                );
              })}
            </div>

            {/* Right Row Indicator */}
            <span className="w-3 text-center font-mono text-[9px] font-semibold text-zinc-400">
              {row}
            </span>
          </div>
        ))}
      </div>

      {/* ── Legend ─────────────────────────────────────────────── */}
      <div className="mt-3 flex items-center justify-center gap-4 border-t border-white/10 pt-2.5 text-[10px] text-zinc-400">
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] border border-white/15 bg-zinc-800/70" />
          <span>Available</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] bg-gradient-to-tr from-primary to-rose-600 shadow-xs shadow-primary/50" />
          <span className="text-zinc-200 font-medium">Selected</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] border border-white/5 bg-zinc-800/30 line-through text-zinc-600" />
          <span>Occupied</span>
        </div>
      </div>

      {/* ── Inline Warning (Max Seats) ─────────────────────────── */}
      <AnimatePresence>
        {alertMsg && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-2 flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>{alertMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Selection Summary & Confirm Action ──────────────────── */}
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] p-2.5">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Ticket className="h-3 w-3 text-primary" />
              <span className="text-[11px] font-medium text-zinc-300">
                {selectedSeats.length > 0
                  ? `${selectedSeats.length} ${selectedSeats.length === 1 ? 'seat' : 'seats'} selected`
                  : 'Select seats (max 5)'}
              </span>
            </div>

            {selectedSeats.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {selectedSeats.map((seat) => (
                  <span
                    key={seat}
                    className="inline-flex items-center rounded-sm bg-primary/20 px-1.5 py-0.2 text-[10px] font-bold text-rose-300 border border-primary/30"
                  >
                    {seat}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="text-right">
            <div className="text-xs font-bold text-white">
              ₹{totalAmount}
            </div>
            {selectedSeats.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                disabled={confirmed}
                className="inline-flex items-center gap-1 text-[10px] text-zinc-400 hover:text-white transition-colors cursor-pointer"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Confirm Button */}
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={handleConfirm}
          disabled={selectedSeats.length === 0 || confirmed}
          className={`mt-2.5 w-full flex items-center justify-center gap-2 rounded-xl py-2 px-3 text-xs font-semibold shadow-md transition-all duration-200 cursor-pointer ${
            confirmed
              ? 'bg-emerald-600 text-white cursor-default'
              : selectedSeats.length === 0
                ? 'bg-zinc-800 text-zinc-500 border border-white/5 cursor-not-allowed'
                : 'bg-gradient-to-r from-primary via-primary-dull to-rose-600 text-white shadow-primary/30 hover:shadow-primary/50'
          }`}
        >
          {confirmed ? (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>Confirmed! Preparing tickets…</span>
            </>
          ) : (
            <>
              <Check className="h-3.5 w-3.5" />
              <span>
                Confirm {selectedSeats.length > 0 ? `${selectedSeats.length} Seats` : 'Selection'}
                {selectedSeats.length > 0 ? ` • ₹${totalAmount}` : ''}
              </span>
            </>
          )}
        </motion.button>
      </div>
    </motion.div>
  );
};

export default SeatPickerWidget;
