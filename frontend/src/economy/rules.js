// Money numbers, kept free of three.js so they can be unit-tested in Node.

export const STARTING_CASH = 50;
export const PICKUP_RANGE = 1.3; // metres
export const PICKUP_LIFETIME = 90; // seconds before dropped cash is gone (someone else took it)

// Getting arrested costs you: a base fee plus more for each star, never more than you have.
export function arrestFine(cash, stars) {
  return Math.max(0, Math.min(cash, 50 + stars * 40));
}

// Delivery pay: a base rate plus a bit per 100 m, plus a tip if you're quick about it.
export function deliveryPay(distance, secondsLeft) {
  const base = 40 + Math.round(distance / 100) * 15;
  const tip = secondsLeft > 20 ? Math.round(secondsLeft / 2) : 0;
  return base + tip;
}

// Race prize: more for each second you beat the clock by.
export function racePay(secondsLeft) {
  return 120 + Math.round(Math.max(0, secondsLeft) * 3);
}

export const BOUNTY_PAY = 250;

// The HUD shows money like an old arcade counter: $00000150.
export function formatCash(amount) {
  return `$${String(Math.max(0, Math.round(amount))).padStart(8, '0')}`;
}
