import type { reservationStatusEnum } from '../../db/schema/enums.schema.js';

export type ReservationStatus = (typeof reservationStatusEnum.enumValues)[number];

/** A reservation as the API exposes it. `user` / `show` are ids (Mongo-era field names are kept). */
export interface ReservationRecord {
  _id: string;
  user: string;
  show: string;
  seatIds: string[];
  status: ReservationStatus;
  amount: number;
  expiresAt: Date;
  idempotencyKey: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** `GET /api/reservations/:id` populates the show. */
export interface ReservationShowSummary {
  _id: string;
  showDateTime: Date;
  showPrice: number;
  movie: { _id: string; title: string } | null;
}

export type ReservationDetail = Omit<ReservationRecord, 'show'> & { show: ReservationShowSummary };

export interface CreateReservationInput {
  id: string;
  userId: string;
  showId: string;
  seatIds: string[];
  amount: number;
  expiresAt: Date;
  idempotencyKey: string | null;
}

export interface HoldReservationSeatsInput {
  userId: string;
  showId: string;
  seatIds: string[];
  ttlMs?: number;
  idempotencyKey?: string | null;
}

/** What a sweep returns for each reservation it flipped to EXPIRED. */
export type ExpiredReservation = {
  id: string;
  showId: string;
  seatIds: string[];
};
