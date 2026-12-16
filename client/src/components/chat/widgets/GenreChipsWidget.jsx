const POPULAR_GENRES = ['Action', 'Sci-Fi', 'Comedy', 'Drama', 'Horror', 'Romance', 'Thriller', 'Animation'];

export const GenreChipsWidget = ({ onSelectGenre }) => (
  <div className="flex flex-wrap gap-2">
    {POPULAR_GENRES.map((genre) => (
      <button
        key={genre}
        type="button"
        onClick={() => onSelectGenre(genre)}
        className="rounded-full border border-white/10 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:border-white/25 hover:bg-white/5 hover:text-white"
      >
        {genre}
      </button>
    ))}
  </div>
);

export default GenreChipsWidget;
