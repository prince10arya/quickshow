import { Heart } from '@phosphor-icons/react';
import { MovieGrid } from '../components/MovieCard';
import SectionHeader from '../components/SectionHeader';
import EmptyState from '../components/EmptyState';
import { useAppContext } from '../context/AppContext';

const Favourite = () => {
  const { favoriteMovies } = useAppContext();

  if (favoriteMovies.length === 0) {
    return (
      <EmptyState
        icon={Heart}
        title="No favourites yet"
        description="Tap the heart on any movie to save it here."
        actionTo="/movies"
        actionLabel="Browse movies"
      />
    );
  }

  return (
    <main className="page-gutter min-h-[80vh] pb-24 pt-28 md:pt-32">
      <SectionHeader as="h1" title="Your favourites" count={favoriteMovies.length} />
      <MovieGrid movies={favoriteMovies} />
    </main>
  );
};

export default Favourite;
