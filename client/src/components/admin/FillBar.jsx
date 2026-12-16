// Seat fill indicator. The track is neutral, the fill is the accent. Exposed as a progressbar for assistive tech.
const FillBar = ({ sold, capacity, pct, className = '' }) => (
  <div
    role="progressbar"
    aria-label="Seats sold"
    aria-valuemin={0}
    aria-valuemax={capacity}
    aria-valuenow={sold}
    aria-valuetext={`${sold} of ${capacity} seats sold`}
    className={`h-1.5 w-full overflow-hidden rounded-full bg-white/10 ${className}`}
  >
    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(pct, sold > 0 ? 2 : 0)}%` }} />
  </div>
);

export default FillBar;
