import { MovieGrid } from './MovieCard';
import SectionHeader from './SectionHeader';

const YouMayLike = ({ shows, excludeId }) => {
  const picks = shows.filter((m) => m._id !== excludeId).slice(0, 5);
  if (picks.length === 0) return null;

  return (
    <section>
      <SectionHeader title="You may also like" actionTo="/movies" />
      <MovieGrid movies={picks} />
    </section>
  );
};

export default YouMayLike;
