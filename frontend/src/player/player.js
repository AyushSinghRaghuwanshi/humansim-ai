// Player character: camera-relative WASD movement, walk/run, collision, curb steps.
import * as THREE from 'three';
import { Humanoid } from '../characters/humanoid.js';

const WALK_SPEED = 2.1;
const RUN_SPEED = 5.6;
const RADIUS = 0.35;

export class Player {
  constructor(scene, { position, appearance, castShadow }) {
    this.avatar = new Humanoid(appearance, { castShadow });
    this.object3d = this.avatar.object3d;
    this.object3d.position.copy(position);
    scene.add(this.object3d);
    this.velocity = new THREE.Vector3();
    this.heading = 0;
    this.keys = new Set();
    this.radius = RADIUS;
    this.frozen = false;
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get position() {
    return this.object3d.position;
  }

  update(dt, cameraYaw, collision, heightAt, dynamicCircles) {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const running = k.has('ShiftLeft') || k.has('ShiftRight');
    const target = new THREE.Vector3();
    if (!this.frozen && (f || s)) {
      // Camera looks along -Z rotated by yaw; build forward/right on the ground plane.
      const fx = -Math.sin(cameraYaw), fz = -Math.cos(cameraYaw);
      const rx = Math.cos(cameraYaw), rz = -Math.sin(cameraYaw);
      target.set(fx * f + rx * s, 0, fz * f + rz * s).normalize().multiplyScalar(running ? RUN_SPEED : WALK_SPEED);
    }
    const accel = target.lengthSq() > 0 ? 10 : 14;
    this.velocity.lerp(target, 1 - Math.exp(-accel * dt));
    const pos = this.object3d.position;
    pos.x += this.velocity.x * dt;
    pos.z += this.velocity.z * dt;
    collision.resolve(pos, RADIUS, dynamicCircles);
    pos.y = THREE.MathUtils.lerp(pos.y, heightAt(pos.x, pos.z), 1 - Math.exp(-18 * dt));

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > 0.2) {
      const desired = Math.atan2(this.velocity.x, this.velocity.z);
      let delta = desired - this.heading;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.heading += delta * (1 - Math.exp(-12 * dt));
    }
    this.object3d.rotation.y = this.heading;
    this.avatar.update(dt, speed);
    return speed;
  }
}
