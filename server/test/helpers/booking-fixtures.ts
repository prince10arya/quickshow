import type { TestDb } from './test-db.js';

export const USER_A = '11111111-1111-4111-8111-111111111111';
export const USER_B = '22222222-2222-4222-8222-222222222222';
export const SHOW_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SHOW_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const MOVIE_ID = '603';

/** Two users, one movie and two shows (price 250 each). Call after `testDb.reset()`. */
export const seedCatalog = async (testDb: TestDb): Promise<void> => {
  await testDb.exec(`
    INSERT INTO users (id, name, email, password_hash) VALUES
      ('${USER_A}', 'Ada', 'ada@example.com', 'x'),
      ('${USER_B}', 'Bob', 'bob@example.com', 'x');
    INSERT INTO movies (id, title, overview, poster_path, release_date, vote_average, runtime)
      VALUES ('${MOVIE_ID}', 'The Matrix', 'Neo.', '/p.jpg', '1999-03-31', 8.7, 136);
    INSERT INTO shows (id, movie_id, starts_at, price) VALUES
      ('${SHOW_1}', '${MOVIE_ID}', now() + interval '1 day', 250),
      ('${SHOW_2}', '${MOVIE_ID}', now() + interval '2 days', 250);
  `);
};
