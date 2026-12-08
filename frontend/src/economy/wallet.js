import { pence, STARTING_CASH } from './rules.js';

// The player's cash. Saved in the browser, so it survives a reload.
const KEY = 'humansim.wallet.v1';

export class Wallet {
  constructor(hud) {
    this.hud = hud;
    const saved = Number(localStorage.getItem(KEY));
    this.cash = Number.isFinite(saved) && localStorage.getItem(KEY) !== null ? saved : STARTING_CASH;
    this.hud.setMoney(this.cash);
  }

  earn(amount) {
    this.cash = pence(this.cash + amount);
    this.changed(amount);
  }

  spend(amount) {
    const paid = pence(Math.min(this.cash, amount));
    this.cash = pence(this.cash - paid);
    this.changed(-paid);
    return paid;
  }

  changed(delta) {
    localStorage.setItem(KEY, String(this.cash));
    this.hud.setMoney(this.cash, delta);
  }
}
