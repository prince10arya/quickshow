import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../../config/db.js';
import { toNumber } from '../../utils/pg-values.js';
import type { ShowPricing } from './inventory.types.js';

type ShowRow = {
  id: string;
  price: string;
  movieTitle: string | null;
}

export const inventoryRepository = {
  async findShow(showId: string, executor: DbExecutor = db): Promise<ShowPricing | null> {
    const result = await executor.execute<ShowRow>(sql`
      SELECT s.id, s.price, m.title AS "movieTitle"
      FROM shows s
      LEFT JOIN movies m ON m.id = s.movie_id
      WHERE s.id = ${showId}::uuid
    `);
    const row = result.rows[0];
    return row ? { id: row.id, price: toNumber(row.price), movieTitle: row.movieTitle } : null;
  },

  /** Durable (paid) seats of a show, from `show_seats`. */
  async listOccupiedSeatIds(showId: string, executor: DbExecutor = db): Promise<string[]> {
    const result = await executor.execute<{ seatId: string }>(sql`
      SELECT seat_id AS "seatId" FROM show_seats WHERE show_id = ${showId}::uuid
    `);
    return result.rows.map((row) => row.seatId);
  },
};
