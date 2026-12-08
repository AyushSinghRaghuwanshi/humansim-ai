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

// Money is pounds and pence (the town is in England), kept to the penny.
export const pence = (amount) => Math.round(amount * 100) / 100;

// The HUD shows money like an old arcade counter: £000150.00.
export function formatCash(amount) {
  const [pounds, p] = Math.max(0, pence(amount)).toFixed(2).split('.');
  return `£${pounds.padStart(6, '0')}.${p}`;
}

// Talk of dollars (or cents) in something a resident says: the town uses pounds and pence.
export const DOLLARS = /\$|\bdollars?\b|\bbucks\b|\bUSD\b|\bcents?\b/i;

// A price as it is written: £3, £3.20, or 60p under a pound.
export function formatPrice(amount) {
  const value = Math.max(0, pence(amount));
  if (value > 0 && value < 1) return `${Math.round(value * 100)}p`;
  return Number.isInteger(value) ? `£${value}` : `£${value.toFixed(2)}`;
}

// A price as it is said aloud: "3 pounds 20", "3 pounds", "60p".
export function spokenMoney(text) {
  return text.replace(/£(\d+)(?:\.(\d{2}))?/g, (_, pounds, p) => {
    const whole = `${pounds} ${pounds === '1' ? 'pound' : 'pounds'}`;
    return p && p !== '00' ? `${whole} ${Number(p)}` : whole;
  });
}
