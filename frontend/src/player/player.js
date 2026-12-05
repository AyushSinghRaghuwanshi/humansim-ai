import * as THREE from 'three';
import { Person } from '../characters/people.js';

const WALK_SPEED = 2.1;
const RUN_SPEED = 5.2;
const RADIUS = 0.35;

export class Player {
  constructor(scene, { position, outfit, rand, castShadow }) {
    this.body = new Person(outfit, rand, { castShadow });
    this.object3d = this.body.object3d;
    this.object3d.position.copy(position);
    scene.add(this.object3d);

    this.velocity = new THREE.Vector3();
    this.heading = 0;
    this.radius = RADIUS;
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

  update(dt, cameraYaw, collision, heightAt, otherPeople) {
    const forward = (this.held('KeyW', 'ArrowUp') ? 1 : 0) - (this.held('KeyS', 'ArrowDown') ? 1 : 0);
    const strafe = (this.held('KeyD', 'ArrowRight') ? 1 : 0) - (this.held('KeyA', 'ArrowLeft') ? 1 : 0);
    const wanted = new THREE.Vector3();
    if (forward || strafe) {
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
    if (speed > 0.2) {
      const turn = Math.atan2(this.velocity.x, this.velocity.z) - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-12 * dt));
    }
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, speed);
    return speed;
  }
}
