import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Fleet, generateParkingSlots, SLOT_RULES, kerbOffset, emergencyCount } from '../src/traffic/fleet.js';
import { driverProfile, PROFILE_BOUNDS } from '../src/traffic/driverProfiles.js';
import { resolveTraffic, TRAFFIC_DENSITY } from '../src/traffic/density.js';
import { VEHICLE_TYPES, TYPE_NAMES } from '../src/traffic/vehicleTypes.js';
import { Traffic, routeTo, buildRoadGraph } from '../src/traffic/traffic.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout.json', import.meta.url)));
const params = (query) => new URLSearchParams(query);

test('parking slots are deterministic, at the kerb and clear of junctions, crossings and the U-turns', () => {
  const slots = generateParkingSlots(layout);
  assert.deepEqual(generateParkingSlots(layout), slots);
  assert.ok(slots.length >= 40, `enough slots for the densest preset (${slots.length})`);
  const centres = layout.roads.map((r) => r.center);
  const half = layout.road_width / 2;
  for (const s of slots) {
    const across = s.axis === 'z' ? s.x : s.z;
    const along = s.axis === 'z' ? s.z : s.x;
    // Kerbside: on the asphalt, beyond the driving lane (lane centre 1.9 m, car half-width <= 1.02).
    const lateral = Math.abs(across - s.roadCenter);
    assert.ok(lateral < half && lateral > 1.9 + 1.02, `slot ${s.id} lateral ${lateral}`);
    for (const c of centres) assert.ok(Math.abs(along - c) >= SLOT_RULES.junctionClear, `slot ${s.id} too near a junction`);
    assert.ok(Math.abs(along) <= SLOT_RULES.edgeClear);
    assert.ok(layout.buildings.some((b) => b.id === s.buildingId));
  }
  // Spaced out along each kerb.
  for (const a of slots) for (const b of slots) {
    if (a !== b && a.roadId === b.roadId && a.side === b.side) assert.ok(Math.abs(a.along - b.along) >= SLOT_RULES.spacing - 1e-9);
  }
  // Near homes, offices, shops and cafés.
  const kinds = new Set(slots.map((s) => s.buildingKind));
  for (const kind of ['home', 'office', 'shop', 'cafe']) assert.ok(kinds.has(kind), kind);
  assert.ok(kerbOffset(layout, 'sedan') + VEHICLE_TYPES.sedan.width / 2 < half);
});

test('fleet: stable ids, types, colours and an emergency crew; parked vehicles hold distinct slots', () => {
  const a = Fleet.build(layout, { moving: 45, parked: 30, seed: 3 });
  const b = Fleet.build(layout, { moving: 45, parked: 30, seed: 3 });
  assert.deepEqual(a.listVehicles(), b.listVehicles());
  const vehicles = a.listVehicles();
  assert.equal(vehicles.length, 75);
  assert.equal(new Set(vehicles.map((v) => v.id)).size, 75);
  assert.equal(vehicles.filter((v) => v.state === 'driving').length, 45);
  assert.equal(vehicles.filter((v) => v.type === 'police').length, emergencyCount(45).police);
  assert.equal(vehicles.filter((v) => v.type === 'ambulance').length, 1);
  for (const v of vehicles) {
    assert.ok(TYPE_NAMES.includes(v.type));
    assert.match(v.colour, /^#[0-9a-f]{6}$/);
  }
  const parked = vehicles.filter((v) => v.state === 'parked');
  assert.equal(parked.length, 30);
  assert.equal(new Set(parked.map((v) => v.slotId)).size, 30);
  assert.ok(parked.every((v) => !VEHICLE_TYPES[v.type].emergency));
  assert.ok(new Set(vehicles.map((v) => v.type)).size >= 9, 'a varied fleet');
});

test('fleet API: claim, nearest free slot, park, unpark', () => {
  const fleet = Fleet.build(layout, { moving: 10, parked: 5, seed: 1 });
  const events = [];
  fleet.subscribe((e) => events.push(e.type));
  const car = fleet.listVehicles().find((v) => v.state === 'driving' && v.type !== 'police' && v.type !== 'ambulance');
  assert.equal(fleet.claimVehicle(car.id, 'res_1'), true);
  assert.equal(fleet.claimVehicle(car.id, 'res_2'), false, 'someone else owns it');
  assert.equal(fleet.vehiclesOf('res_1')[0].id, car.id);

  const home = layout.buildings.find((b) => b.kind === 'home');
  const slot = fleet.nearestFreeSlot(home.entrance.x, home.entrance.z);
  assert.ok(slot.free);
  const own = fleet.nearestFreeSlot(0, 0, slot.buildingId);
  assert.equal(own.buildingId, slot.buildingId, 'the building\'s own slot wins');

  assert.equal(fleet.parkVehicle(car.id, slot.id), true);
  assert.equal(fleet.getVehicle(car.id).state, 'parking');
  assert.equal(fleet.getSlot(slot.id).vehicleId, car.id, 'reserved on the way');
  assert.notEqual(fleet.nearestFreeSlot(slot.x, slot.z)?.id, slot.id);
  const other = fleet.listVehicles().find((v) => v.state === 'driving' && v.id !== car.id);
  assert.equal(fleet.parkVehicle(other.id, slot.id), false, 'slot taken');
  assert.equal(fleet.arrived(car.id), true);
  assert.equal(fleet.getVehicle(car.id).state, 'parked');

  assert.equal(fleet.unparkVehicle(car.id), true);
  assert.equal(fleet.getVehicle(car.id).state, 'driving');
  assert.equal(fleet.getSlot(slot.id).vehicleId, null);
  assert.equal(fleet.unparkVehicle(car.id), false, 'already driving');
  assert.equal(fleet.parkVehicle(car.id, slot.id, { immediate: true }), true);
  assert.equal(fleet.getVehicle(car.id).state, 'parked');
  assert.deepEqual(events, ['claim', 'park', 'parked', 'unpark', 'parked']);
});

test('driver profiles are deterministic per vehicle and stay inside their bounds', () => {
  assert.deepEqual(driverProfile('veh_007', 'sedan'), driverProfile('veh_007', 'sedan'));
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    for (const type of TYPE_NAMES) {
      const p = driverProfile(`veh_${i}`, type);
      for (const [key, [lo, hi]] of Object.entries(PROFILE_BOUNDS)) {
        assert.ok(p[key] >= lo - 1e-9 && p[key] <= hi + 1e-9, `${key} ${p[key]}`);
      }
      seen.add(p.preferredSpeed.toFixed(1));
    }
  }
  assert.ok(seen.size > 10, 'drivers differ');
});

test('density presets, ?traffic= and the old ?cars= override', () => {
  assert.deepEqual(resolveTraffic(params(''), {}), { trafficDensity: 'medium', carCount: 45, parkedCount: 30 });
  for (const [name, preset] of Object.entries(TRAFFIC_DENSITY)) {
    const r = resolveTraffic(params(`traffic=${name}`), {});
    assert.equal(r.carCount, preset.moving);
    assert.ok(r.parkedCount >= 20 && r.parkedCount <= 40);
  }
  assert.equal(resolveTraffic(params('traffic=low'), {}).carCount, 30);
  assert.equal(resolveTraffic(params('traffic=experimental'), {}).carCount, 80);
  assert.equal(resolveTraffic(params(''), { trafficDensity: 'high' }).carCount, 60);
  assert.equal(resolveTraffic(params('cars=12'), { trafficDensity: 'high' }).carCount, 12);
  assert.equal(resolveTraffic(params('cars=500'), {}).carCount, 100);
  assert.equal(resolveTraffic(params('traffic=bogus'), {}).trafficDensity, 'medium');
  assert.equal(resolveTraffic(params('parked=25'), {}).parkedCount, 25);
});

test('routes reach the slot\'s lane without U-turns at junctions', () => {
  const nodes = buildRoadGraph(layout);
  const junction = nodes.find((n) => n.junction);
  const [a, b] = [junction.links[0], junction.id];
  const target = nodes[junction.links[1]];
  const path = routeTo(nodes, a, b, target.id, target.links.find((id) => id !== junction.id));
  assert.ok(path && path.length >= 2);
  let prev = a, cur = b;
  for (const next of path) {
    assert.ok(nodes[cur].links.includes(next));
    if (nodes[cur].links.length > 1) assert.notEqual(next, prev, 'no U-turn at a junction');
    [prev, cur] = [cur, next];
  }
});

test('headless traffic: a parked car pulls out and drives; a moving car drives to a slot and parks; nobody overlaps', () => {
  const traffic = new Traffic(null, layout, 30, false, null, 11, { signalPolicy: 'actuated', parked: 20, emergencies: true });
  traffic.nextResponse = 1;
  const far = { x: 1e4, z: 1e4 };
  const parked = traffic.fleet.listVehicles().find((v) => v.state === 'parked');
  const mover = traffic.cars.find((c) => !c.kerbParked && !c.emergency);
  assert.equal(traffic.unparkVehicle(parked.id), true);
  const slot = traffic.nearestFreeSlot(mover.position.x, mover.position.z);
  assert.equal(traffic.parkVehicle(mover.id, slot.id), true);
  let responded = false, overlaps = 0;
  const start = traffic.byId.get(parked.id).position.clone();
  for (let step = 0; step < 20 * 240 && traffic.fleet.getVehicle(mover.id).state !== 'parked'; step++) {
    traffic.update(0.05, [], 0, far, far);
    responded ||= traffic.cars.some((c) => c.emergencyActive);
    const cs = traffic.cars;
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const p = cs[i], q = cs[j];
      const dx = q.position.x - p.position.x, dz = q.position.z - p.position.z;
      if (dx * dx + dz * dz > 49) continue;
      const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
      if (Math.abs(Math.cos(p.heading - q.heading)) < 0.95) continue;
      if (Math.abs(dx * fx + dz * fz) < (p.length + q.length) / 2 - 0.1 && Math.abs(dx * fz - dz * fx) < p.halfWidth + q.halfWidth - 0.1) overlaps++;
    }
  }
  const pulledOut = traffic.byId.get(parked.id);
  assert.equal(pulledOut.kerbParked, false);
  assert.ok(pulledOut.position.distanceTo(start) > 20, 'it drove off');
  assert.equal(traffic.fleet.getVehicle(mover.id).state, 'parked', 'reached its slot');
  const at = traffic.fleet.getSlot(slot.id);
  assert.ok(Math.hypot(mover.position.x - at.x, mover.position.z - at.z) < 0.5, 'standing in the slot');
  assert.equal(mover.kerbParked, true);
  assert.ok(responded, 'an emergency vehicle ran a response trip');
  assert.equal(overlaps, 0);
});
