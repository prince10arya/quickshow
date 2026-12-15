import type { TestDb } from './test-db.js';

const quote = (value: string): string => `'${value.replace(/'/g, "''")}'`;

export const USER_ID = '00000000-0000-4000-8000-000000000001';
export const BOOKING_ID = '00000000-0000-4000-8000-000000000002';
export const SHOW_ID = '00000000-0000-4000-8000-0000000000a1';
export const PAST_SHOW_ID = '00000000-0000-4000-8000-0000000000a2';
export const OTHER_SHOW_ID = '00000000-0000-4000-8000-0000000000a3';

export interface SeedMovie {
  id: string;
  title: string;
  rating: number;
  genres: string[];
}

export const GENRES: Record<string, number> = { Action: 28, Comedy: 35, 'Science Fiction': 878 };

/** Inserts the genre table, the given movies (with their genres) and a user + booking used to occupy seats. */
export const seedCatalog = async (db: TestDb, movies: SeedMovie[]): Promise<void> => {
  await db.exec(
    `INSERT INTO genres (id, name) VALUES ${Object.entries(GENRES)
      .map(([name, id]) => `(${id}, ${quote(name)})`)
      .join(', ')};`
  );
  for (const movie of movies) {
    await db.exec(`
      INSERT INTO movies (id, title, overview, poster_path, backdrop_paths, release_date, tagline, vote_average, runtime, casts)
      VALUES (${quote(movie.id)}, ${quote(movie.title)}, ${quote(`Overview of ${movie.title}. `.repeat(12))},
        ${quote(`https://img/${movie.id}.jpg`)}, ARRAY['https://img/b1.jpg','https://img/b2.jpg'], '2024-05-17',
        'A tagline', ${movie.rating}, 120,
        '["Cast One", {"name": "Cast Two"}, {"original_name": "Cast Three"}]'::jsonb);
    `);
    for (const genre of movie.genres) {
      await db.exec(`INSERT INTO movie_genres (movie_id, genre_id) VALUES (${quote(movie.id)}, ${GENRES[genre]});`);
    }
  }
  await db.exec(`
    INSERT INTO users (id, name, email, password_hash) VALUES ('${USER_ID}', 'Test User', 'test@example.com', 'x');
  `);
};

export const seedShow = async (
  db: TestDb,
  show: { id: string; movieId: string; startsAt: string; price: number }
): Promise<void> => {
  await db.exec(`
    INSERT INTO shows (id, movie_id, starts_at, price)
    VALUES ('${show.id}', ${quote(show.movieId)}, ${quote(show.startsAt)}, ${show.price});
  `);
};

/** Marks seats as booked for a show (creates one CONFIRMED booking owning them). */
export const occupySeats = async (db: TestDb, showId: string, seats: string[]): Promise<void> => {
  const bookingId = showId.replace(/.$/, 'b');
  await db.exec(`
    INSERT INTO bookings (id, user_id, show_id, seat_ids, amount, status)
    VALUES ('${bookingId}', '${USER_ID}', '${showId}', ARRAY[${seats.map(quote).join(',')}], 100, 'CONFIRMED');
    INSERT INTO show_seats (show_id, seat_id, booking_id, user_id)
    VALUES ${seats.map((seat) => `('${showId}', ${quote(seat)}, '${bookingId}', '${USER_ID}')`).join(', ')};
  `);
};

export const hoursFromNow = (hours: number): string => new Date(Date.now() + hours * 3_600_000).toISOString();
