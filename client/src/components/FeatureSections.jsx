import { MovieGrid } from './MovieCard';
import SectionHeader from './SectionHeader';
import { useAppContext } from '../context/AppContext';

const HOME_LIMIT = 10;

const FeatureSections = () => {
  const { shows } = useAppContext();
  if (shows.length === 0) return null;

  return (
    <section className="page-gutter pt-16 md:pt-20">
      <SectionHeader title="Now showing" actionTo="/movies" />
      <MovieGrid movies={shows.slice(0, HOME_LIMIT)} />
    </section>
  );
};

export default FeatureSections;
