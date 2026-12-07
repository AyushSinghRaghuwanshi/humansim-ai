import * as THREE from 'three';
import { HEAT_PER_HIT } from '../combat/rules.js';

// Press G near a car to enter it or pull its driver out. Arcade handling: W/S throttle and brake (hold S to
// reverse), A/D steer, Space handbrake. Hit something hard and you slow down; hit a person
// fast enough and they go flying.

const ENTER_RANGE = 3.2;
const MAX_SPEED = 26; // m/s, ~94 km/h
const MAX_REVERSE = 7;
const ACCEL = 8;
const BRAKE = 18;
const DRAG = 0.35;
const WHEELBASE = 2.7;
const MAX_STEER = 0.62;
const RUN_OVER_SPEED = 3; // m/s; slower than this just nudges people aside
const PERSON_RADIUS = 0.3;
const CAR_HEAT = 0.5; // taking a car with someone in it
const TAKEOVER_SECONDS = 1.35;
const APPROACH_SPEED = 3.2;
const DRAG_START = 0.34;
const DRAG_END = 0.74;
const GRIP_RELEASE = 0.78;

function approachSpeed(speed, target, change) {
  const delta = target - speed;
  return speed + Math.sign(delta) * Math.min(Math.abs(delta), change);
}

// Rock a vehicle on its suspension: pitch (nose down positive) and roll in radians, decaying
// (drawn in carVisuals.js).
export function joltCar(car, pitch, roll) {
  car.jolt = { pitch: (car.jolt?.pitch ?? 0) * 0.5 + pitch, roll: (car.jolt?.roll ?? 0) * 0.5 + roll, t: 0 };
}

export class Driving {
  constructor({ player, traffic, npcs, fights, collision, heightAt, roadHeightAt = () => 0, hud, sounds, impacts = null }) {
    Object.assign(this, { player, traffic, npcs, fights, collision, heightAt, roadHeightAt, hud, sounds, impacts });
    this.car = null;
    this.steer = 0;
    this.keys = player.keys;
    this.bumper = new THREE.Vector3();
    this.exitPosition = new THREE.Vector3();
    this.grip = new THREE.Vector3();
    this.takeover = null;
  }

  get driving() {
    return Boolean(this.car);
  }

  nearestCar() {
    let best = null, bestDist = ENTER_RANGE;
    for (const car of this.traffic.cars) {
      const d = Math.hypot(car.position.x - this.player.position.x, car.position.z - this.player.position.z);
      if (d < bestDist) { best = car; bestDist = d; }
    }
    return best;
  }

  // G pressed.
  toggle() {
    if (this.player.arrested || this.takeover) return;
    if (this.car) this.getOut();
    else if (!this.player.down) {
      const car = this.nearestCar();
      if (car) this.getIn(car);
    }
  }

  getIn(car) {
    const occupant = this.traffic.ensureOccupant?.(car);
    car.driver = 'player';
    car.parked = false;
    car.speed = Math.min(car.speed, 2);
    this.car = car;
    this.player.velocity.set(0, 0, 0);
    this.steer = 0;
    car.frontSteer = 0;
    if (!occupant) {
      this.player.object3d.visible = false;
      return;
    }
    const left = this.side(car, -1);
    const forward = { x: Math.sin(car.heading), z: Math.cos(car.heading) };
    const otherCars = this.traffic.colliders(car);
    const point = (side, along) => {
      const pos = new THREE.Vector3(car.position.x + left.x * side + forward.x * along, 0,
        car.position.z + left.z * side + forward.z * along);
      this.collision.resolve(pos, this.player.radius, otherCars);
      pos.y = this.heightAt(pos.x, pos.z);
      return pos;
    };
    const dx = this.player.position.x - car.position.x;
    const dz = this.player.position.z - car.position.z;
    const side = dx * left.x + dz * left.z;
    const along = dx * forward.x + dz * forward.z;
    const width = car.halfWidth ?? 0.9;
    const door = car.spec?.driverZ ?? -0.19;
    const atDoor = point(width + 0.34, door + 0.06);
    const approach = [atDoor];
    if (side < width - 0.15) {
      const end = Math.sign(along || 1) * ((car.length ?? 4.3) / 2 + 0.45);
      approach.unshift(point(side < 0 ? -width - 0.38 : side, end), point(width + 0.38, end));
    }
    const seat = occupant.position.clone();
    const exit = point(width + 0.98, door - 0.04);
    const back = atDoor.clone().add(exit).sub(seat);
    this.collision.resolve(back, this.player.radius, otherCars);
    back.y = this.heightAt(back.x, back.z);
    this.takeover = { occupant, elapsed: 0, seat, exit, atDoor, back, approach, reached: false, released: false };
    car.speed = 0;
    car.blockedFor = 0;
    this.player.object3d.visible = true;
  }

  updateTakeover(dt) {
    const car = this.car;
    const transfer = this.takeover;
    const player = this.player;
    const driver = transfer.occupant;
    let remaining = dt;
    while (transfer.approach.length > 0 && remaining > 0) {
      const waypoint = transfer.approach[0];
      const distance = player.position.distanceTo(waypoint);
      if (distance > 0.001) {
        const walkingTime = Math.min(remaining, distance / APPROACH_SPEED);
        player.heading = Math.atan2(waypoint.x - player.position.x, waypoint.z - player.position.z);
        player.object3d.rotation.y = player.heading;
        player.position.lerp(waypoint, walkingTime * APPROACH_SPEED / distance);
        player.body.update(walkingTime, APPROACH_SPEED);
        remaining -= walkingTime;
        if (player.position.distanceToSquared(waypoint) > 1e-6) return;
      }
      transfer.approach.shift();
    }
    if (transfer.approach.length > 0) return;
    if (!transfer.reached) {
      transfer.reached = true;
      player.heading = Math.atan2(transfer.seat.x - player.position.x, transfer.seat.z - player.position.z);
      player.object3d.rotation.y = player.heading;
      player.body.play('pull', { speed: player.body.moveLength('pull') / TAKEOVER_SECONDS });
    }
    transfer.elapsed += remaining;
    const t = Math.min(1, transfer.elapsed / TAKEOVER_SECONDS);
    car.doorSwing = -1.25 * THREE.MathUtils.smoothstep(t, 0, 0.24) * (1 - THREE.MathUtils.smoothstep(t, 0.83, 1));
    const pull = THREE.MathUtils.smoothstep(t, DRAG_START, DRAG_END);
    player.position.lerpVectors(transfer.atDoor, transfer.back, pull);
    driver.position.lerpVectors(transfer.seat, transfer.exit, pull);
    driver.object3d.rotation.y = car.heading + pull * Math.PI * 0.32;
    if (t >= GRIP_RELEASE && !transfer.released) {
      transfer.released = true;
      driver.body.play('stand', { speed: driver.body.moveLength('stand') / ((1 - GRIP_RELEASE) * TAKEOVER_SECONDS) });
    }
    driver.body.update(remaining, 0);
    player.body.update(remaining, t > DRAG_START && t < DRAG_END ? -player.body.walkSpeed : 0);
    if (!transfer.released) {
      const weight = THREE.MathUtils.smoothstep(t, 0.18, 0.33) * (1 - THREE.MathUtils.smoothstep(t, DRAG_END, GRIP_RELEASE));
      driver.body.braceForDrag(Math.sin(pull * Math.PI / 2));
      player.body.gripOrigin(this.grip);
      driver.body.dragGrip(this.grip, this.grip, weight);
      player.body.gripWithRightHand(this.grip, weight);
    }
    if (t >= 1) this.finishTakeover();
  }

  finishTakeover() {
    const { occupant: driver, exit } = this.takeover;
    const car = this.car;
    this.takeover = null;
    car.occupant = null;
    car.doorSwing = 0;
    this.player.object3d.visible = false;
    this.player.body.reset();
    driver.position.copy(exit);
    driver.heading = driver.targetHeading = driver.object3d.rotation.y;
    driver.body.reset();
    this.npcs.releaseTrafficDriver(driver);
    this.fights.heat += CAR_HEAT;
    this.fights.quietFor = 0;
    driver.timesHitByPlayer++;
    const fight = driver.bravery > 0.6;
    if (fight) {
      driver.setState('fight', 10);
      driver.doing = 'trying to get their car back';
    } else driver.runFrom(car.position);
    this.hud.showDialogue(driver.name, fight ? "Hey! That's my car! Get out!" : 'My car! Somebody stop them!', 'driver');
    this.npcs.witness(car.position.clone(), this.fights.stars, driver);
  }

  getOut() {
    const car = this.car;
    if (!car) return;
    if (this.takeover) this.finishTakeover();
    const pos = this.player.position;
    const others = [...this.traffic.colliders(), ...this.npcs.colliders()];
    const forwardX = Math.sin(car.heading), forwardZ = Math.cos(car.heading);
    const sides = [this.side(car, -1), this.side(car, 1), { x: -forwardX, z: -forwardZ }, { x: forwardX, z: forwardZ }];
    let best = Infinity;
    for (let i = 0; i < sides.length; i++) {
      const distance = i < 2 ? 1.7 : 2.6;
      const x = car.position.x + sides[i].x * distance;
      const z = car.position.z + sides[i].z * distance;
      const point = this.exitPosition.set(x, 0, z);
      this.collision.resolve(point, this.player.radius, others);
      const correction = Math.hypot(point.x - x, point.z - z);
      if (correction < best) {
        best = correction;
        pos.set(point.x, this.heightAt(point.x, point.z), point.z);
      }
      if (correction < 0.01) break;
    }
    this.player.velocity.set(0, 0, 0);
    this.player.heading = car.heading;
    this.player.object3d.rotation.y = car.heading;
    this.player.object3d.visible = true;
    car.driver = null;
    car.parked = true;
    car.parkedFor = 0;
    car.speed = 0;
    car.braking = false;
    this.car = null;
    this.hud.setSpeed(null);
  }

  // Unit vector to the car's right (sign 1) or left (sign -1).
  side(car, sign) {
    return { x: -Math.cos(car.heading) * sign, z: Math.sin(car.heading) * sign };
  }

  held(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  update(dt) {
    const car = this.car;
    if (!car) {
      const near = this.player.down || this.player.arrested ? null : this.nearestCar();
      return near ? (near.parked ? 'E / G  get in the car' : 'E / G  pull driver out') : null;
    }
    if (this.takeover) {
      this.updateTakeover(dt);
      return null;
    }
    const throttle = this.held('KeyW', 'ArrowUp');
    const reverse = this.held('KeyS', 'ArrowDown');
    const steerIn = (this.held('KeyA', 'ArrowLeft') ? 1 : 0) - (this.held('KeyD', 'ArrowRight') ? 1 : 0);
    const handbrake = this.held('Space');

    let v = car.speed;
    if (handbrake || (throttle && reverse)) {
      v = approachSpeed(v, 0, BRAKE * 1.2 * dt);
    } else if (throttle) {
      v = v < 0 ? approachSpeed(v, 0, BRAKE * dt)
        : THREE.MathUtils.damp(v, MAX_SPEED, ACCEL / MAX_SPEED, dt);
    } else if (reverse) {
      v = v > 0 ? approachSpeed(v, 0, BRAKE * dt)
        : approachSpeed(v, -MAX_REVERSE, ACCEL * 0.6 * dt);
    } else {
      v = approachSpeed(v * Math.exp(-DRAG * dt), 0, 1.5 * dt);
    }

    // Less steering lock at speed, so it doesn't spin out on the straights.
    const lock = MAX_STEER / (1 + Math.abs(v) / 14);
    this.steer = THREE.MathUtils.lerp(this.steer, steerIn * lock, 1 - Math.exp(-8 * dt));
    car.heading += (v / WHEELBASE) * Math.tan(this.steer) * dt * (handbrake ? 1.5 : 1);

    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const beforeX = car.position.x, beforeZ = car.position.z;
    const others = this.traffic.colliders(car);
    // Limit each movement step so the bumpers cannot skip through narrow objects.
    const steps = Math.max(1, Math.ceil(Math.abs(v) * dt / 0.3));
    for (let step = 0; step < steps; step++) {
      car.position.x += fx * v * dt / steps;
      car.position.z += fz * v * dt / steps;
      for (const end of [1.15, -1.15]) {
        const x = car.position.x + fx * end, z = car.position.z + fz * end;
        const bumper = this.bumper.set(x, 0, z);
        if (this.impacts?.breakables.collide(bumper, 0.95, v * Math.sign(end), { x: fx * Math.sign(end), z: fz * Math.sign(end) })) {
          this.sounds.thump(Math.min(1.5, Math.abs(v) / 10));
          this.impacts.sparks.burst({ x, y: 0.45, z }, { x: fx * Math.sign(v), z: fz * Math.sign(v) }, Math.abs(v) / 12);
          this.impacts.shake.add(Math.min(0.25, Math.abs(v) / 80));
          joltCar(car, 0.05, 0);
          v *= 0.78;
        }
        this.collision.resolve(bumper, 0.95, others);
        car.position.x += bumper.x - x;
        car.position.z += bumper.z - z;
      }
    }
    const moved = ((car.position.x - beforeX) * fx + (car.position.z - beforeZ) * fz) * Math.sign(v);
    const expected = Math.abs(v) * dt;
    if (expected - moved > 0.02) {
      if (Math.abs(v) > 3) this.sounds.thump(Math.min(1.6, 0.5 + Math.abs(v) / 10));
      if (Math.abs(v) > 3) this.crash(car, v, fx, fz);
      // Head on, the car bounces back a little instead of just stopping dead; a glancing blow
      // keeps some of its speed along the wall.
      const kept = Math.max(0, moved / expected);
      v = kept < 0.15 && Math.abs(v) > 5 ? -v * 0.12 : v * kept * 0.7;
    }
    car.speed = v;
    car.braking = handbrake || (reverse && v >= 0);
    car.frontSteer = this.steer;
    car.position.y = this.roadHeightAt(car.position.x, car.position.z);

    this.hitPeople(car, v);
    this.player.position.set(car.position.x, this.heightAt(car.position.x, car.position.z), car.position.z);
    this.player.heading = car.heading;
    this.hud.setSpeed(Math.abs(v) * 3.6);
    return 'E / G  get out';
  }

  // A hard stop against a wall or another vehicle: sparks at the bumper, a camera jolt, the car
  // rocks on its suspension, and a vehicle that was hit rocks too and stops for a moment.
  crash(car, v, fx, fz) {
    const strength = Math.min(1.6, Math.abs(v) / 10);
    const s = Math.sign(v);
    const at = { x: car.position.x + fx * 1.9 * s, y: 0.5, z: car.position.z + fz * 1.9 * s };
    car.damage = Math.min(1, (car.damage ?? 0) + strength * 0.08);
    if (!this.impacts) return;
    this.impacts.sparks.burst(at, { x: -fz, z: fx }, strength);
    this.impacts.sparks.burst(at, { x: fz, z: -fx }, strength * 0.7);
    this.impacts.shake.add(0.12 + strength * 0.35);
    joltCar(car, -0.11 * strength * s, (Math.random() - 0.5) * 0.08 * strength);
    const hit = this.traffic.cars.find((other) => other !== car && Math.hypot(other.position.x - at.x, other.position.z - at.z) < (other.length ?? 4.4) / 2 + 1.2);
    if (hit) {
      const side = Math.sin(hit.heading - car.heading);
      joltCar(hit, 0.05 * strength, 0.09 * strength * Math.sign(side || 1));
      hit.stunned = Math.max(hit.stunned ?? 0, 2 + strength * 2);
      hit.damage = Math.min(1, (hit.damage ?? 0) + strength * 0.08);
    }
  }

  // People against the car's real outline (a box the size of the car), not a point in front of
  // it. Whoever the bumper meets at speed is struck and thrown along the car's path; nobody is
  // ever left inside the car's body, standing or lying down.
  hitPeople(car, v) {
    const s = Math.sign(v || 1);
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading); // the car's nose
    const rx = fz, rz = -fx; // the car's right side
    const halfLength = (car.length ?? 4.4) / 2 + PERSON_RADIUS;
    const halfWidth = (car.width ?? 1.8) / 2 + PERSON_RADIUS;
    for (const person of this.npcs.people) {
      if (!person.visible) continue;
      const dx = person.position.x - car.position.x, dz = person.position.z - car.position.z;
      const along = dx * fx + dz * fz;
      const side = dx * rx + dz * rz;
      if (Math.abs(along) > halfLength || Math.abs(side) > halfWidth) continue;
      // Met by the bumper (the leading metre of the car) while moving, or caught by its side.
      const bumper = along * s > halfLength - 1.1;
      if (person.standing && !person.flight && bumper && Math.abs(v) > RUN_OVER_SPEED) {
        this.strike(car, person, v, along, side, { fx, fz, rx, rz, halfLength });
        continue;
      }
      // Otherwise out to the nearer edge: along the car if they're at an end, sideways if not.
      // Someone lying in the road is pushed aside, not shoved along in front of the car.
      const outSide = halfWidth - Math.abs(side);
      const outEnd = halfLength - Math.abs(along);
      if (outEnd < outSide && (person.standing || person.flight)) {
        const to = Math.sign(along || s) * (halfLength + 0.02);
        person.position.x += fx * (to - along);
        person.position.z += fz * (to - along);
        // Still in the air when the car catches up: carried on at the car's speed.
        const f = person.flight;
        if (f && Math.sign(along) === s) {
          const ahead = (f.vx * fx + f.vz * fz) * s;
          if (ahead < Math.abs(v)) { f.vx += fx * s * (Math.abs(v) - ahead); f.vz += fz * s * (Math.abs(v) - ahead); }
        }
      } else {
        const to = Math.sign(side || 1) * (halfWidth + 0.02);
        person.position.x += rx * (to - side);
        person.position.z += rz * (to - side);
      }
      if (!person.standing && Math.abs(v) > 2) car.speed *= 0.97; // rolling over a body is a bump
    }
  }

  strike(car, person, v, along, side, { fx, fz, rx, rz, halfLength }) {
    const speed = Math.abs(v);
    const s = Math.sign(v);
    const result = person.takeHit(speed > 9 ? 999 : 40 + speed * 6, { x: car.position.x, z: car.position.z }, this.fights.stars, { vehicle: speed });
    if (!result) return;
    // Put them at the bumper, in front of the car, never inside it.
    const to = s * halfLength;
    person.position.x += fx * (to - along);
    person.position.z += fz * (to - along);
    // Thrown ahead of the car at a little under its speed, and off to the side they were hit on;
    // the faster the car, the higher they go.
    const offCentre = side / ((car.width ?? 1.8) / 2);
    const down = result === 'knockout' || result === 'floored';
    const forward = speed * (result === 'knockout' ? 1.05 : down ? 0.8 : 0.5);
    const sideways = speed * 0.25 * offCentre + (Math.random() - 0.5) * 0.6;
    person.throwBy({ x: fx * s * forward + rx * sideways, z: fz * s * forward + rz * sideways },
      down ? Math.min(4.5, 0.6 + speed * 0.28) : 0);
    // The car feels it: a jolt, a lurch, a shake and a loud thud.
    const strength = Math.min(1.4, speed / 12);
    car.speed *= down ? 0.62 : 0.85;
    car.damage = Math.min(1, (car.damage ?? 0) + strength * 0.04);
    joltCar(car, -0.06 * strength * s, (Math.random() - 0.5) * 0.06 * strength);
    this.impacts?.shake.add(0.1 + strength * 0.25);
    this.sounds.thump(1.2 + strength * 0.4);
    this.fights.heat += down ? 1 : HEAT_PER_HIT;
    this.fights.quietFor = 0;
    this.npcs.witness(person.position.clone(), this.fights.stars, person);
  }
}
