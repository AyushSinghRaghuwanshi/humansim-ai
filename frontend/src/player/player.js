import * as THREE from 'three';
import { Person } from '../characters/people.js';
import { PLAYER_MAX_HEALTH } from '../combat/rules.js';

const WALK_SPEED = 2.1;
const RUN_SPEED = 4.6; // the run clip is a jog; much faster and the legs look frantic
const RADIUS = 0.35;
const PUNCH_COOLDOWN = 0.55;
const PUNCH_SPEED = 1.8; // the pack's punch has a slow wind-up; play it faster
const REGEN_DELAY = 8; // seconds after the last hit before health creeps back
const REGEN_RATE = 2.5;

export class Player {
  constructor(scene, { position, outfit, rand, castShadow }) {
    this.body = new Person(outfit, rand, { castShadow });
    this.object3d = this.body.object3d;
    this.object3d.position.copy(position);
    this.spawn = position.clone();
    scene.add(this.object3d);

    this.velocity = new THREE.Vector3();
    this.heading = 0;
    this.radius = RADIUS;
    this.health = PLAYER_MAX_HEALTH;
    this.down = false;
    this.arrested = false; // in handcuffs: can't move or swing
    this.punchCooldown = 0;
    this.sinceHurt = 99;
    this.keys = new Set();
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get position() {
    return this.object3d.position;
  }

  held(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  // Start a punch, turning towards `target` (a Vector3) if given. Returns false if we can't
  // swing right now. The fight code decides who gets hit, a moment later, mid-swing.
  punch(target) {
    if (this.down || this.arrested || this.punchCooldown > 0) return false;
    if (target) this.heading = Math.atan2(target.x - this.position.x, target.z - this.position.z);
    this.body.play('punch', { speed: PUNCH_SPEED });
    this.punchCooldown = PUNCH_COOLDOWN;
    return true;
  }

  hurt(amount) {
    if (this.down) return;
    this.health = Math.max(0, this.health - amount);
    this.sinceHurt = 0;
    if (this.health === 0) {
      this.down = true;
      this.body.knockDown();
    } else if (!this.body.busy) {
      this.body.play('flinch', { speed: 1.4 });
    }
  }

  respawn() {
    this.down = false;
    this.health = PLAYER_MAX_HEALTH;
    this.velocity.set(0, 0, 0);
    this.object3d.position.copy(this.spawn);
    this.body.reset();
  }

  update(dt, cameraYaw, collision, heightAt, otherPeople) {
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    this.sinceHurt += dt;
    if (!this.down && this.sinceHurt > REGEN_DELAY) this.health = Math.min(PLAYER_MAX_HEALTH, this.health + REGEN_RATE * dt);

    const forward = (this.held('KeyW', 'ArrowUp') ? 1 : 0) - (this.held('KeyS', 'ArrowDown') ? 1 : 0);
    const strafe = (this.held('KeyD', 'ArrowRight') ? 1 : 0) - (this.held('KeyA', 'ArrowLeft') ? 1 : 0);
    const wanted = new THREE.Vector3();
    // No walking while lying down or mid-punch.
    const canMove = !this.down && !this.arrested && this.punchCooldown < PUNCH_COOLDOWN * 0.35;
    if (canMove && (forward || strafe)) {
      // Move relative to where the camera is looking.
      const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw);
      const rx = Math.cos(cameraYaw), rz = -Math.sin(cameraYaw);
      const speed = this.held('ShiftLeft', 'ShiftRight') ? RUN_SPEED : WALK_SPEED;
      wanted.set(fx * forward + rx * strafe, 0, fz * forward + rz * strafe).normalize().multiplyScalar(speed);
    }
    const response = wanted.lengthSq() > 0 ? 10 : 14; // stop a bit quicker than we start
    this.velocity.lerp(wanted, 1 - Math.exp(-response * dt));

    const pos = this.object3d.position;
    pos.x += this.velocity.x * dt;
    pos.z += this.velocity.z * dt;
    collision.resolve(pos, RADIUS, otherPeople);
    pos.y = THREE.MathUtils.lerp(pos.y, heightAt(pos.x, pos.z), 1 - Math.exp(-18 * dt));

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.2 && canMove) {
      const turn = Math.atan2(this.velocity.x, this.velocity.z) - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-12 * dt));
    }
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, speed);
    return speed;
  }
}
