import { FilmSlate } from '@phosphor-icons/react';

// Poster thumbnail. The placeholder sits underneath, so a missing or broken image still looks intentional.
const Poster = ({ src, title, className = 'h-12 w-8' }) => (
  <span className={`relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-zinc-800 ring-1 ring-white/10 ${className}`}>
    <FilmSlate size={14} className="text-zinc-600" aria-hidden="true" />
    {src && (
      <img
        src={src}
        alt={title ? `${title} poster` : ''}
        loading="lazy"
        onError={(e) => { e.currentTarget.style.display = 'none'; }}
        className="absolute inset-0 h-full w-full object-cover"
      />
    )}
  </span>
);

export default Poster;
