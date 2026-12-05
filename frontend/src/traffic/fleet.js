// The persistent fleet: every vehicle in town with a stable id, type, colour and owner, and
// the kerbside parking slots they can stand in. Plain data and numbers (no Three.js), so it
// runs in Node tests; traffic.js turns the records into cars on the road and keeps them in
// step through subscribe().
//
// A vehicle is in one of three states:
//   'parked'  - standing in slot `slotId`;
//   'driving' - part of the moving traffic (slotId is null);
//   'parking' - driving to slot `slotId`, which is already reserved for it.
//
// API for the resident AI (all ids are strings):
//   listSlots()                        every slot: {id, x, z, heading, buildingId, roadId, vehicleId, free}
//   nearestFreeSlot(x, z, buildingId?) closest slot nobody holds, preferring the building's own
//   claimVehicle(vehicleId, ownerId)   make ownerId the owner (fails if someone else owns it)
//   parkVehicle(vehicleId, slotId, {immediate})  drive to (or, immediate, appear in) the slot
//   unparkVehicle(vehicleId)           leave the slot and join the traffic
//   vehiclesOf(ownerId), getVehicle(id), getSlot(id), listVehicles()

import { seededRandom } from '../world/random.js';
import { VEHICLE_TYPES, TYPE_NAMES, paintFor, halfWidth } from './vehicleTypes.js';

export const PARKING_KINDS = new Set(['home', 'apartment', 'office', 'shop', 'cafe', 'restaurant', 'market', 'community_centre']);
export const SLOT_RULES = {
  junctionClear: 19, // metres from a junction centre: clear of the stop line, crossing and turns
  edgeClear: 178, // |along| limit: the U-turns near the edge of town swing across both lanes
  spacing: 12, // between slot centres on the same kerb: room to drive in and out forwards
  kerbGap: 0.06, // between the tyres and the kerb
  maxEntranceDistance: 4.5, // the entrance must be this close to the kerb
};
const FACING_TO_ROAD = { e: ['z', 1], w: ['z', -1], s: ['x', 1], n: ['x', -1] };

// Lateral offset of a parked vehicle's centre from the road's centre line.
export function kerbOffset(layout, type = 'sedan') {
  return layout.road_width / 2 - SLOT_RULES.kerbGap - halfWidth(type);
}

// Direction of travel in the lane on `side` (+1 / -1) of a road, matching traffic.js: cars
// keep to the side right(d) = (-d.z, d.x) of their direction d.
export function laneDirection(axis, side) {
  return axis === 'z' ? { x: 0, z: -side } : { x: side, z: 0 };
}

// Kerbside parking slots in front of homes, offices, shops and cafés. Deterministic: the
// same layout always gives the same slots, in the same order.
export function generateParkingSlots(layout) {
  const half = layout.road_width / 2;
  const crossCentres = { x: [], z: [] }; // junction coordinates along each road axis
  for (const r of layout.roads) crossCentres[r.axis === 'z' ? 'x' : 'z'].push(r.center);
  const candidates = [];
  for (const b of layout.buildings) {
    if (!PARKING_KINDS.has(b.kind) || !b.entrance) continue;
    const [axis, dirSign] = FACING_TO_ROAD[b.facing] ?? [];
    if (!axis) continue;
    // The road in front: the nearest centre line in the facing direction.
    const across = axis === 'z' ? b.entrance.x : b.entrance.z;
    const along = axis === 'z' ? b.entrance.z : b.entrance.x;
    const road = layout.roads.filter((r) => r.axis === axis && (r.center - across) * dirSign > 0)
      .sort((p, q) => Math.abs(p.center - across) - Math.abs(q.center - across))[0];
    if (!road) continue;
    if (Math.abs(road.center - across) - half > SLOT_RULES.maxEntranceDistance) continue;
    const side = Math.sign(across - road.center);
    for (const shift of [0, -SLOT_RULES.spacing, SLOT_RULES.spacing]) candidates.push({ road, side, along: along + shift, building: b, shift });
  }
  // Junctions along this road are where the crossing roads meet it.
  const okAlong = (road, along) => Math.abs(along) <= SLOT_RULES.edgeClear
    && crossCentres[road.axis === 'z' ? 'z' : 'x'].every((c) => Math.abs(along - c) >= SLOT_RULES.junctionClear);
  // Keep the slot right in front of each building first, then the neighbours either side.
  candidates.sort((p, q) => Math.abs(p.shift) - Math.abs(q.shift) || p.road.id.localeCompare(q.road.id)
    || p.side - q.side || p.along - q.along);
  const kept = [];
  for (const c of candidates) {
    if (!okAlong(c.road, c.along)) continue;
    if (kept.some((k) => k.road === c.road && k.side === c.side && Math.abs(k.along - c.along) < SLOT_RULES.spacing)) continue;
    kept.push(c);
  }
  kept.sort((p, q) => p.road.id.localeCompare(q.road.id) || p.side - q.side || p.along - q.along);
  const offset = kerbOffset(layout);
  return kept.map((c, i) => {
    const lateral = c.road.center + c.side * offset;
    const x = c.road.axis === 'z' ? lateral : c.along;
    const z = c.road.axis === 'z' ? c.along : lateral;
    const d = laneDirection(c.road.axis, c.side);
    let nearest = null, best = Infinity;
    for (const b of layout.buildings) {
      const e = b.entrance ?? b;
      const dist = Math.hypot(e.x - x, e.z - z);
      if (dist < best) { best = dist; nearest = b; }
    }
    return {
      id: `slot_${String(i).padStart(3, '0')}`,
      x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000,
      heading: Math.atan2(d.x, d.z),
      roadId: c.road.id, axis: c.road.axis, roadCenter: c.road.center, side: c.side, along: c.along,
      buildingId: nearest?.id ?? c.building.id, buildingKind: nearest?.kind ?? c.building.kind,
      vehicleId: null,
    };
  });
}

// Split `n` between types in proportion to their weights (largest remainder), so even a small
// fleet gets a bit of everything, then shuffle deterministically.
function composition(n, weightKey, rand) {
  const types = TYPE_NAMES.filter((t) => VEHICLE_TYPES[t][weightKey] > 0);
  const total = types.reduce((s, t) => s + VEHICLE_TYPES[t][weightKey], 0);
  const raw = types.map((t) => ({ t, exact: (n * VEHICLE_TYPES[t][weightKey]) / total }));
  const out = [];
  for (const r of raw) for (let k = 0; k < Math.floor(r.exact); k++) out.push(r.t);
  raw.sort((a, b) => (b.exact % 1) - (a.exact % 1) || a.t.localeCompare(b.t));
  for (let i = 0; out.length < n; i++) out.push(raw[i % raw.length].t);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// How many police cars and ambulances drive round among `moving` vehicles.
export function emergencyCount(moving) {
  if (moving < 10) return { police: 0, ambulance: 0 };
  return { police: moving >= 55 ? 2 : 1, ambulance: 1 };
}

export class Fleet {
  constructor(slots, vehicles) {
    this.slots = slots;
    this.slotById = new Map(slots.map((s) => [s.id, s]));
    this.vehicles = vehicles;
    this.byId = new Map(vehicles.map((v) => [v.id, v]));
    this.listeners = new Set();
  }

  // moving: vehicles in traffic; parked: vehicles standing in slots (capped by the slot count).
  static build(layout, { moving = 45, parked = 30, seed = 7 } = {}) {
    const rand = seededRandom(seed);
    const slots = generateParkingSlots(layout);
    const vehicles = [];
    const add = (type, state, slotId = null) => {
      const id = `veh_${String(vehicles.length).padStart(3, '0')}`;
      vehicles.push({ id, type, colour: paintFor(type, rand()), ownerId: null, state, slotId });
    };
    const { police, ambulance } = emergencyCount(moving);
    const civilians = composition(Math.max(0, moving - police - ambulance), 'weight', rand);
    // Emergency vehicles go in at fixed places in the list so ids stay put as density changes.
    for (let i = 0; i < police; i++) civilians.splice(Math.min(civilians.length, 3 + i * 20), 0, 'police');
    if (ambulance) civilians.splice(Math.min(civilians.length, 7), 0, 'ambulance');
    for (const type of civilians) add(type, 'driving');

    // Parked vehicles: a deterministic shuffle of the slots, so they spread across town.
    const order = slots.map((s) => s.id);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const parkedTypes = composition(Math.min(parked, slots.length), 'parkWeight', rand);
    parkedTypes.forEach((type, i) => add(type, 'parked', order[i]));
    const fleet = new Fleet(slots, vehicles);
    for (const v of vehicles) if (v.slotId) fleet.slotById.get(v.slotId).vehicleId = v.id;
    return fleet;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) listener(event);
  }

  getVehicle(id) { return this.byId.get(id) ?? null; }
  getSlot(id) { return this.slotById.get(id) ?? null; }
  listVehicles() { return this.vehicles.map((v) => ({ ...v })); }
  vehiclesOf(ownerId) { return this.vehicles.filter((v) => v.ownerId === ownerId).map((v) => ({ ...v })); }

  listSlots() {
    return this.slots.map(({ id, x, z, heading, buildingId, roadId, vehicleId }) => ({
      id, x, z, heading, buildingId, roadId, vehicleId, free: vehicleId === null,
    }));
  }

  // The closest free slot to (x, z). With a buildingId, that building's own slots win if it
  // has a free one.
  nearestFreeSlot(x, z, buildingId = null) {
    let best = null, bestScore = Infinity;
    for (const s of this.slots) {
      if (s.vehicleId !== null) continue;
      const score = Math.hypot(s.x - x, s.z - z) + (buildingId && s.buildingId !== buildingId ? 1e6 : 0);
      if (score < bestScore) { best = s; bestScore = score; }
    }
    return best ? this.listSlots().find((s) => s.id === best.id) : null;
  }

  claimVehicle(vehicleId, ownerId) {
    const v = this.byId.get(vehicleId);
    if (!v || ownerId == null || (v.ownerId !== null && v.ownerId !== ownerId)) return false;
    v.ownerId = ownerId;
    this.emit({ type: 'claim', vehicleId, ownerId });
    return true;
  }

  releaseVehicle(vehicleId, ownerId = null) {
    const v = this.byId.get(vehicleId);
    if (!v || (ownerId !== null && v.ownerId !== ownerId)) return false;
    v.ownerId = null;
    this.emit({ type: 'release', vehicleId });
    return true;
  }

  freeSlotOf(v) {
    if (v.slotId) {
      const s = this.slotById.get(v.slotId);
      if (s?.vehicleId === v.id) s.vehicleId = null;
    }
    v.slotId = null;
  }

  // Send a vehicle to a slot. It reserves the slot at once; the traffic simulation drives it
  // there and calls arrived() (state 'parking' until then). With {immediate: true} it is
  // parked there straight away. Returns false if the slot is held by another vehicle.
  parkVehicle(vehicleId, slotId, { immediate = false } = {}) {
    const v = this.byId.get(vehicleId);
    const s = this.slotById.get(slotId);
    if (!v || !s || (s.vehicleId !== null && s.vehicleId !== vehicleId)) return false;
    if (v.state === 'parked' && v.slotId === slotId) return true;
    const from = v.slotId;
    this.freeSlotOf(v);
    s.vehicleId = vehicleId;
    v.slotId = slotId;
    v.state = immediate ? 'parked' : 'parking';
    this.emit({ type: immediate ? 'parked' : 'park', vehicleId, slotId, from });
    return true;
  }

  // The vehicle reached its reserved slot.
  arrived(vehicleId) {
    const v = this.byId.get(vehicleId);
    if (!v || v.state !== 'parking') return false;
    v.state = 'parked';
    this.emit({ type: 'parked', vehicleId, slotId: v.slotId });
    return true;
  }

  // Leave the slot (or give up on reaching one) and join the moving traffic.
  unparkVehicle(vehicleId) {
    const v = this.byId.get(vehicleId);
    if (!v || v.state === 'driving') return false;
    const slotId = v.slotId;
    const wasParked = v.state === 'parked';
    this.freeSlotOf(v);
    v.state = 'driving';
    this.emit({ type: 'unpark', vehicleId, slotId, wasParked });
    return true;
  }
}
