import { FilmSlate } from '@phosphor-icons/react';
import { MovieGrid } from '../components/MovieCard';
import SectionHeader from '../components/SectionHeader';
import EmptyState from '../components/EmptyState';
import { useAppContext } from '../context/AppContext';

const Movies = () => {
  const { shows } = useAppContext();

  if (shows.length === 0) {
    return (
      <EmptyState
        icon={FilmSlate}
        title="No movies showing yet"
        description="New shows are added regularly. Check back soon."
      />
    );
  }

  return (
    <main className="page-gutter min-h-[80vh] pb-24 pt-28 md:pt-32">
      <SectionHeader as="h1" title="Now showing" count={shows.length} />
      <MovieGrid movies={shows} />
    </main>
  );
};

export default Movies;
