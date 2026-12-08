// Trips carry on until arrival, as simulation/trips.py. A resident who chooses somewhere to go
// keeps going until they arrive, two hours pass, they become unavailable or someone asks them out.
// Where to go and when is still the policy's choice; this only sets how long one choice lasts.

export const TRIP_LIMIT = 120; // simulated minutes

export class Trips {
  constructor(world, familyDecisions = null) {
    this.world = world;
    this.familyDecisions = familyDecisions;
    this.since = new Map();
  }

  committed(r) {
    const started = this.since.get(r.id);
    if (started == null || r.unavailable || r.goal == null || r.reached) return false;
    if (this.familyDecisions?.pending(r.id) != null) return false;
    return this.world.minute - started < TRIP_LIMIT;
  }

  chose(r, action, minute = this.world.minute) {
    if (action !== 0 && !r.unavailable) this.since.set(r.id, minute);
  }
}
