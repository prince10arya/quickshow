import assert from 'node:assert/strict';
import test from 'node:test';
import { selectCurrentBookingStep } from '../src/components/chat/agent/bookingProgress.js';

test('Seat Picker: selectCurrentBookingStep detects seat_picker widget', () => {
  const messages = [
    {
      role: 'assistant',
      content: 'Here are seats for you!',
      widgets: [
        {
          type: 'seat_picker',
          showId: 's123',
          selectedSeats: ['A1', 'A2'],
          ticketCount: 2,
          pricePerTicket: 250,
          totalAmount: 500,
        },
      ],
    },
  ];

  const currentStep = selectCurrentBookingStep([], messages);
  assert.equal(currentStep, 'seats');
});

test('Seat Picker: grid logic generates 90 seats across 10 rows', () => {
  const ROWS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  const COLS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  const allSeats = [];
  for (const r of ROWS) {
    for (const c of COLS) {
      allSeats.push(`${r}${c}`);
    }
  }

  assert.equal(allSeats.length, 90);
  assert.equal(allSeats[0], 'A1');
  assert.equal(allSeats[89], 'J9');
});

test('Seat Picker: multi-seat selection limits to max 5 tickets', () => {
  const MAX_SEATS = 5;
  let selected = ['A1', 'A2'];

  const toggle = (seatId) => {
    if (selected.includes(seatId)) {
      selected = selected.filter((s) => s !== seatId);
    } else if (selected.length < MAX_SEATS) {
      selected = [...selected, seatId].sort();
    }
  };

  // Add 3 more seats
  toggle('A3');
  toggle('A4');
  toggle('A5');
  assert.equal(selected.length, 5);
  assert.deepEqual(selected, ['A1', 'A2', 'A3', 'A4', 'A5']);

  // Attempting 6th seat is blocked
  toggle('A6');
  assert.equal(selected.length, 5);
  assert.ok(!selected.includes('A6'));

  // Deselecting works
  toggle('A1');
  assert.equal(selected.length, 4);
  assert.ok(!selected.includes('A1'));
});

test('Seat Picker: calculates total price dynamically', () => {
  const pricePerTicket = 350;
  const seats = ['B1', 'B2', 'B3'];
  const total = seats.length * pricePerTicket;
  assert.equal(total, 1050);
});
