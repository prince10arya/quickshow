import { sql } from 'drizzle-orm';
import { db, type DbExecutor } from '../config/db.js';

type SeatRow = { showId: string; seatId: string };

export const seatsRepository = {
  /** Seat ids that are already booked for a show (`show_seats`). */
  async findOccupiedSeatIds(showId: string, executor: DbExecutor = db): Promise<string[]> {
    const result = await executor.execute<{ seatId: string }>(
      sql`SELECT seat_id AS "seatId" FROM show_seats WHERE show_id = ${showId}::uuid ORDER BY seat_id`
    );
    return result.rows.map((row) => row.seatId);
  },

  /** Occupied seat ids grouped by show; shows with no booked seats map to an empty array. */
  async findOccupiedByShowIds(showIds: readonly string[], executor: DbExecutor = db): Promise<Map<string, string[]>> {
    const grouped = new Map<string, string[]>(showIds.map((id) => [id, []]));
    if (showIds.length === 0) return grouped;

    const ids = sql.join(
      showIds.map((id) => sql`${id}::uuid`),
      sql`, `
    );
    const result = await executor.execute<SeatRow>(
      sql`SELECT show_id::text AS "showId", seat_id AS "seatId" FROM show_seats WHERE show_id IN (${ids}) ORDER BY seat_id`
    );
    for (const row of result.rows) grouped.get(row.showId)?.push(row.seatId);
    return grouped;
  },
};
