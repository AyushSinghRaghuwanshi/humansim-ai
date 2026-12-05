import * as THREE from 'three';
import { HEAT_PER_HIT } from '../combat/rules.js';

// Lets the player take any car: walk up, press G. If someone was driving it they get
// thrown out and are not happy about it. Arcade handling: W/S throttle and brake (hold S to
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
const CAR_HEAT = 0.5; // taking a car with someone in it

export class Driving {
  constructor({ player, traffic, npcs, fights, collision, heightAt, hud, sounds }) {
    Object.assign(this, { player, traffic, npcs, fights, collision, heightAt, hud, sounds });
    this.car = null;
    this.steer = 0;
    this.keys = player.keys;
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
    if (this.player.arrested) return;
    if (this.car) this.getOut();
    else if (!this.player.down) {
      const car = this.nearestCar();
      if (car) this.getIn(car);
    }
  }

  getIn(car) {
    const hadDriver = !car.parked;
    car.driver = 'player';
    car.parked = false;
    car.speed = Math.min(car.speed, 2);
    this.car = car;
    this.player.object3d.visible = false;
    this.steer = 0;
    if (hadDriver) {
      // Out you get. They land on the driver's side and decide whether to fight or run.
      const left = this.side(car, -1);
      const driver = this.npcs.spawn({ x: car.position.x + left.x * 1.6, z: car.position.z + left.z * 1.6 });
      if (driver) {
        this.fights.heat += CAR_HEAT;
        this.fights.quietFor = 0;
        driver.timesHitByPlayer++;
        const fight = driver.bravery > 0.6;
        if (fight) { driver.setState('fight', 10); driver.doing = 'trying to get their car back'; } else driver.runFrom(car.position);
        this.hud.showDialogue(driver.name, fight ? "Hey! That's my car! Get out!" : 'My car! Somebody stop them!', 'scripted for now');
        this.npcs.witness(car.position.clone(), this.fights.stars, driver);
      }
    }
  }

  getOut() {
    const car = this.car;
    const left = this.side(car, -1);
    const pos = this.player.position;
    pos.set(car.position.x + left.x * 1.7, pos.y, car.position.z + left.z * 1.7);
    this.collision.resolve(pos, this.player.radius);
    this.player.heading = car.heading;
    this.player.object3d.visible = true;
    car.driver = null;
    car.parked = true;
    car.parkedFor = 0;
    car.speed = 0;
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

  update(dt, cameraYaw) {
    const car = this.car;
    if (!car) {
      const near = this.player.down || this.player.arrested ? null : this.nearestCar();
      return near ? 'G  get in the car' : null;
    }
    const throttle = this.held('KeyW', 'ArrowUp') ? 1 : 0;
    const brake = this.held('KeyS', 'ArrowDown') ? 1 : 0;
    const steerIn = (this.held('KeyA', 'ArrowLeft') ? 1 : 0) - (this.held('KeyD', 'ArrowRight') ? 1 : 0);
    const handbrake = this.held('Space');

    let v = car.speed;
    if (throttle) v += (v < 0 ? BRAKE : ACCEL * (1 - Math.max(0, v) / MAX_SPEED)) * dt;
    if (brake) v -= (v > 0.5 ? BRAKE : ACCEL * 0.6) * dt;
    if (handbrake) v -= Math.sign(v) * Math.min(Math.abs(v), BRAKE * 1.2 * dt);
    if (!throttle && !brake) v -= v * DRAG * dt + Math.sign(v) * Math.min(Math.abs(v), 1.5 * dt);
    v = THREE.MathUtils.clamp(v, -MAX_REVERSE, MAX_SPEED);

    // Less steering lock at speed, so it doesn't spin out on the straights.
    const lock = MAX_STEER / (1 + Math.abs(v) / 14);
    this.steer = THREE.MathUtils.lerp(this.steer, steerIn * lock, 1 - Math.exp(-8 * dt));
    car.heading += (v / WHEELBASE) * Math.tan(this.steer) * dt * (handbrake ? 1.5 : 1);

    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const before = car.position.clone();
    car.position.x += fx * v * dt;
    car.position.z += fz * v * dt;

    // Buildings, palms, lamp posts and other cars: test a circle at each end of the car.
    const others = this.traffic.colliders(car);
    let shove = 0;
    for (const end of [1.15, -1.15]) {
      const c = new THREE.Vector3(car.position.x + fx * end, 0, car.position.z + fz * end);
      const was = c.clone();
      this.collision.resolve(c, 0.95, others);
      shove = Math.max(shove, c.distanceTo(was));
      car.position.x += c.x - was.x;
      car.position.z += c.z - was.z;
    }
    if (shove > 0.02) {
      const moved = Math.hypot(car.position.x - before.x, car.position.z - before.z);
      if (Math.abs(v) > 6) this.sounds.thump(Math.min(1.5, Math.abs(v) / 12));
      v *= Math.min(1, moved / Math.max(Math.abs(v) * dt, 1e-4)) * 0.6;
    }
    car.speed = v;
    car.position.y = 0;

    this.hitPeople(car, v);
    this.player.position.set(car.position.x, this.heightAt(car.position.x, car.position.z), car.position.z);
    this.player.heading = car.heading;
    this.hud.setSpeed(Math.abs(v) * 3.6);
    return 'G  get out';
  }

  hitPeople(car, v) {
    const fx = Math.sin(car.heading) * Math.sign(v || 1), fz = Math.cos(car.heading) * Math.sign(v || 1);
    const front = { x: car.position.x + fx * 1.8, z: car.position.z + fz * 1.8 };
    for (const person of this.npcs.people) {
      if (!person.standing) continue;
      const dx = person.position.x - front.x, dz = person.position.z - front.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.3) continue;
      if (Math.abs(v) > RUN_OVER_SPEED) {
        const result = person.takeHit(Math.abs(v) > 9 ? 999 : 40 + Math.abs(v) * 6, { x: car.position.x, z: car.position.z }, this.fights.stars);
        if (result) {
          this.sounds.thump(1.4);
          this.fights.heat += result === 'knockout' ? 1 : HEAT_PER_HIT;
          this.fights.quietFor = 0;
          this.npcs.witness(person.position.clone(), this.fights.stars, person);
          car.speed *= 0.8;
        }
      } else if (d > 1e-3) {
        person.position.x += (dx / d) * (1.3 - d);
        person.position.z += (dz / d) * (1.3 - d);
      }
    }
  }
}
