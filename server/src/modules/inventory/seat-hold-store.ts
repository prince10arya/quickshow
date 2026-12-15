/**
 * Ephemeral seat hold store (ADR-003: temporary holds are in memory; durable occupied seats are
 * the `show_seats` rows). Holds are all-or-nothing and expire lazily.
 * Because it is in memory it is per process and lost on restart; the durable `reservations` rows
 * are reconciled by `expireStaleReservations()`.
 */
export interface SeatHold {
  reservationId: string;
  userId: string;
  expiresAt: number;
}

export type HoldAttempt = { success: true; heldSeats: string[] } | { success: false; conflictedSeat: string };

export class SeatHoldStore {
  /** "show:{showId}:seat:{seatId}" -> hold */
  private readonly holds = new Map<string, SeatHold>();

  private formatKey(showId: string, seatId: string): string {
    return `show:${showId}:seat:${seatId}`;
  }

  /**
   * Tries to hold every seat. If a single seat has a live hold the whole batch fails and nothing
   * is locked. There is no `await` between the check and the write, so it is atomic in Node.
   */
  async holdSeatsAtomic(
    showId: string,
    seatIds: readonly string[],
    reservationId: string,
    userId: string,
    ttlMs = 300_000
  ): Promise<HoldAttempt> {
    const now = Date.now();

    for (const seatId of seatIds) {
      const key = this.formatKey(showId, seatId);
      const existing = this.holds.get(key);
      if (!existing) continue;
      if (existing.expiresAt > now) return { success: false, conflictedSeat: seatId };
      this.holds.delete(key);
    }

    const expiresAt = now + ttlMs;
    for (const seatId of seatIds) {
      this.holds.set(this.formatKey(showId, seatId), { reservationId, userId, expiresAt });
    }
    return { success: true, heldSeats: [...seatIds] };
  }

  /** Releases seats. When `reservationId` is given only holds owned by that reservation are released. */
  async releaseSeats(showId: string, seatIds: readonly string[], reservationId: string | null = null): Promise<void> {
    for (const seatId of seatIds) {
      const key = this.formatKey(showId, seatId);
      const existing = this.holds.get(key);
      if (existing && (!reservationId || existing.reservationId === reservationId)) this.holds.delete(key);
    }
  }

  /** Releases seats only when the live hold belongs to this user (never someone else's newer hold). */
  releaseSeatsOwnedBy(showId: string, seatIds: readonly string[], userId: string): void {
    for (const seatId of seatIds) {
      const key = this.formatKey(showId, seatId);
      if (this.holds.get(key)?.userId === userId) this.holds.delete(key);
    }
  }

  isSeatHeld(showId: string, seatId: string): boolean {
    return this.getSeatHold(showId, seatId) !== null;
  }

  getSeatHold(showId: string, seatId: string): SeatHold | null {
    const key = this.formatKey(showId, seatId);
    const existing = this.holds.get(key);
    if (!existing) return null;
    if (existing.expiresAt <= Date.now()) {
      this.holds.delete(key);
      return null;
    }
    return existing;
  }

  /** Seat ids of a show that currently have a live hold. */
  listHeldSeatIds(showId: string): string[] {
    const prefix = `show:${showId}:seat:`;
    const held: string[] = [];
    for (const key of [...this.holds.keys()]) {
      if (!key.startsWith(prefix)) continue;
      const seatId = key.slice(prefix.length);
      if (this.isSeatHeld(showId, seatId)) held.push(seatId);
    }
    return held;
  }

  /** Deletes all expired holds and returns how many were removed. */
  sweepExpired(): number {
    const now = Date.now();
    let swept = 0;
    for (const [key, hold] of this.holds.entries()) {
      if (hold.expiresAt <= now) {
        this.holds.delete(key);
        swept += 1;
      }
    }
    return swept;
  }

  /** Empties the store (tests). */
  clear(): void {
    this.holds.clear();
  }
}

export const seatHoldStore = new SeatHoldStore();
