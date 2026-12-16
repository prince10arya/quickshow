import { useNavigate, useParams } from "react-router-dom";
import { useEffect, useState } from "react";
import { ArrowRight, Clock, ArrowLeft } from "@phosphor-icons/react";
import toast from "react-hot-toast";
import Loading from "../components/Loading";
import DateSelect from "../components/DateSelect";
import isoTimeFormat from "../lib/isoTimeFormat";
import { useAppContext } from "../context/AppContext";
import { assets } from "./../assets/assets";

const MAX_SEATS = 5;
const SEATS_PER_ROW = 9;
const groupRows = [
  ["A", "B"],
  ["C", "D"],
  ["E", "F"],
  ["G", "H"],
  ["I", "J"],
];

const seatBase =
  "grid h-6 w-6 place-items-center rounded-md text-[10px] font-medium transition-colors sm:h-7 sm:w-7 xl:h-8 xl:w-8 xl:text-[11px]";

const LegendItem = ({ className, label }) => (
  <span className="inline-flex items-center gap-2">
    <span className={`h-4 w-4 rounded ${className}`} />
    {label}
  </span>
);

const SeatLayout = () => {
  const { id, date } = useParams();
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [selectedTime, setSelectedTime] = useState(null);
  const [show, setShow] = useState(null);
  const [occupiedSeats, setOccupiedSeats] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [loadingSeats, setLoadingSeats] = useState(false);

  const navigate = useNavigate();
  const { axios, user } = useAppContext();

  const getShow = async () => {
    try {
      const { data } = await axios.get(`/api/shows/${id}`);
      if (data.success) setShow(data);
    } catch (error) {
      console.error("Error fetching seat layout", error.message);
    }
  };

  const dates = show ? Object.keys(show.dateTime).sort() : [];
  const activeDate = date && show?.dateTime[date] ? date : dates[0];
  const timings = (activeDate && show?.dateTime[activeDate]) || [];

  const handleSeatClick = (seatId) => {
    if (!selectedTime) return toast("Please select a showtime first");
    if (occupiedSeats.includes(seatId)) return;
    if (!selectedSeats.includes(seatId) && selectedSeats.length >= MAX_SEATS)
      return toast(`You can select up to ${MAX_SEATS} seats`);
    setSelectedSeats((prev) =>
      prev.includes(seatId) ? prev.filter((seat) => seat !== seatId) : [...prev, seatId]
    );
  };

  const selectTime = (item) => {
    if (selectedTime?.showId !== item.showId) {
      setSelectedSeats([]);
      setOccupiedSeats([]);
    }
    setSelectedTime(item);
  };

  const renderSeats = (row) => (
    <div className="flex items-center gap-1 sm:gap-1.5 xl:gap-2" key={row}>
      <span className="w-4 text-center text-[11px] text-zinc-600">{row}</span>
      {Array.from({ length: SEATS_PER_ROW }, (_, i) => {
        const seatId = `${row}${i + 1}`;
        const occupied = occupiedSeats.includes(seatId);
        const selected = selectedSeats.includes(seatId);
        return (
          <button
            type="button"
            onClick={() => handleSeatClick(seatId)}
            key={seatId}
            disabled={occupied}
            aria-pressed={selected}
            aria-label={`Seat ${seatId}${occupied ? ", occupied" : ""}`}
            className={`${seatBase} ${
              occupied
                ? "cursor-not-allowed bg-zinc-800 text-zinc-600"
                : selected
                ? "bg-primary text-white"
                : "border border-white/15 text-zinc-400 hover:border-primary hover:text-white"
            }`}
          >
            {i + 1}
          </button>
        );
      })}
    </div>
  );

  const bookTickets = async () => {
    try {
      if (!user) return toast.error("Log in to continue");
      if (!selectedTime || !selectedSeats.length) return toast.error("Select a showtime and seats first");
      setSubmitting(true);
      const { data } = await axios.post("/api/bookings/create", {
        showId: selectedTime.showId,
        selectedSeats,
      });
      if (data.success) {
        window.location.href = data.url;
        return;
      }
      toast.error(data.message || "Could not create booking");
    } catch (error) {
      console.error("Error in booking", error.message);
      toast.error(error.response?.data?.message || "Could not create booking");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    getShow();
  }, []);

  // /movies/:id/book (or an expired date) → land on the first available date.
  useEffect(() => {
    if (show && activeDate && activeDate !== date) {
      navigate(`/movies/${id}/${activeDate}`, { replace: true });
    }
  }, [show, activeDate, date, id, navigate]);

  // New date → reset the selection and pick its first showtime, so seat
  // availability for that date shows straight away.
  useEffect(() => {
    if (!show) return;
    const first = (activeDate && show.dateTime[activeDate]?.[0]) || null;
    setSelectedTime(first);
    setSelectedSeats([]);
    setOccupiedSeats([]);
  }, [show, activeDate]);

  // Load availability for the chosen showtime; ignore stale responses.
  useEffect(() => {
    if (!selectedTime) return;
    let ignore = false;
    setLoadingSeats(true);
    axios
      .get(`/api/bookings/seats/${selectedTime.showId}`)
      .then(({ data }) => {
        if (ignore) return;
        if (data.success) setOccupiedSeats(data.occupiedSeats);
        else toast.error(data.message);
      })
      .catch((error) => !ignore && console.error("Error fetching occupied seats", error.message))
      .finally(() => !ignore && setLoadingSeats(false));
    return () => { ignore = true; };
  }, [selectedTime, axios]);

  if (!show) return <Loading />;

  const dateLabel = activeDate
    ? new Date(activeDate).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long" })
    : "No upcoming shows";

  const selectDate = (d) => {
    if (d !== activeDate) navigate(`/movies/${id}/${d}`, { replace: true });
  };

  return (
    <main className="page-gutter pb-16 pt-28 md:pt-32">
      <button
        type="button"
        onClick={() => navigate(`/movies/${id}`)}
        className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition-colors hover:text-white"
      >
        <ArrowLeft size={16} /> Back to movie
      </button>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">{show.movie.title}</h1>
      <p className="mt-1 text-sm text-zinc-400">{dateLabel}</p>

      <div className="mt-8 flex flex-col gap-6">
        {/* Date + showtime */}
        <section aria-label="Date and showtime" className="rounded-2xl border border-white/10 bg-zinc-900/60 p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-zinc-300">Date</h2>
          <div className="mt-3">
            {dates.length === 0 ? (
              <p className="text-sm text-zinc-500">No upcoming shows for this movie yet.</p>
            ) : (
              <DateSelect dates={dates} selected={activeDate} onSelect={selectDate} />
            )}
          </div>

          <h2 className="mt-6 text-sm font-semibold text-zinc-300">Showtime</h2>
          {timings.length === 0 ? (
            <p className="mt-3 text-sm text-zinc-500">No showtimes on this date.</p>
          ) : (
            <div role="group" aria-label="Showtimes" className="mt-3 flex flex-wrap gap-2">
              {timings.map((item) => {
                const active = selectedTime?.showId === item.showId;
                return (
                  <button
                    key={item.showId ?? item.time}
                    type="button"
                    onClick={() => selectTime(item)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-white/10 text-zinc-300 hover:border-white/30 hover:text-white"
                    }`}
                  >
                    <Clock size={16} />
                    {isoTimeFormat(item.time)}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Seat map */}
        <section aria-label="Seat map" className="min-w-0 rounded-2xl border border-white/10 bg-zinc-900/30 px-4 py-8 sm:px-6">
          <div className="mx-auto flex flex-col items-center">
            <img src={assets.screenImage} alt="" aria-hidden="true" className="w-full max-w-lg" />
            <p className="mt-1 text-[11px] uppercase tracking-[0.2em] text-zinc-500">Screen</p>

            <p className="mt-6 rounded-full bg-white/5 px-4 py-1.5 text-xs text-zinc-400" aria-live="polite">
              {!selectedTime
                ? "Pick a date and showtime to see seat availability"
                : loadingSeats
                ? "Checking availability…"
                : `${SEATS_PER_ROW * groupRows.flat().length - occupiedSeats.length} seats available · ${isoTimeFormat(selectedTime.time)}`}
            </p>

            <div className="no-scrollbar mt-8 w-full overflow-x-auto">
              <div className={`mx-auto flex w-max flex-col items-center gap-8 transition-opacity ${selectedTime && !loadingSeats ? "" : "opacity-40"}`}>
                <div className="flex flex-col gap-2">{groupRows[0].map(renderSeats)}</div>
                <div className="grid grid-cols-1 gap-x-6 gap-y-8 lg:grid-cols-2 xl:gap-x-12">
                  {groupRows.slice(1).map((group, index) => (
                    <div className="flex flex-col gap-2" key={index}>
                      {group.map(renderSeats)}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-zinc-400">
              <LegendItem className="border border-white/15" label="Available" />
              <LegendItem className="bg-primary" label="Selected" />
              <LegendItem className="bg-zinc-800" label="Occupied" />
            </div>
          </div>
        </section>
      </div>

      {/* Summary */}
      <div className="mt-6 flex flex-col gap-4 rounded-2xl border border-white/10 bg-zinc-900/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {selectedSeats.length
              ? `${selectedSeats.length} of ${MAX_SEATS} seats selected`
              : `Select up to ${MAX_SEATS} seats`}
          </p>
          <p className="mt-0.5 truncate text-xs text-zinc-400">
            {selectedSeats.length
              ? selectedSeats.join(", ")
              : selectedTime
              ? `Showtime ${isoTimeFormat(selectedTime.time)}`
              : "No showtime selected"}
          </p>
        </div>
        <button
          type="button"
          className="btn-primary h-12 shrink-0 px-8 text-sm"
          onClick={bookTickets}
          disabled={!selectedTime || selectedSeats.length === 0 || submitting}
        >
          {submitting ? "Reserving…" : "Proceed to checkout"}
          {!submitting && <ArrowRight size={18} weight="bold" />}
        </button>
      </div>
    </main>
  );
};

export default SeatLayout;
