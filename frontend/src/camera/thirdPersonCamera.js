import * as THREE from 'three';

export const CAMERA_DEFAULTS = {
  sensitivityX: 1,
  sensitivityY: 1,
  invertY: false,
  cameraDistance: 5.2,
};

const TAU = 2 * Math.PI;
const CLEARANCE = 0.22;
const wrap = (yaw) => THREE.MathUtils.euclideanModulo(yaw + Math.PI, TAU) - Math.PI;
// Auto-follow: while moving, the camera swings back behind the direction of travel, but only
// after the mouse has been still for a moment, so looking around is never fought.
const FOLLOW_AFTER = { walking: 1.2, driving: 0.7 }; // seconds without mouse movement
const FOLLOW_RATE = { walking: 1.6, driving: 2.6 }; // how quickly the swing closes (1/s)
const REST_PITCH = { walking: 0.28, driving: 0.2 };

export class ThirdPersonCamera {
  constructor(camera, blockers, heightAt, settings = CAMERA_DEFAULTS) {
    this.camera = camera;
    this.settings = settings;
    this.blockers = blockers.map((solid) => ({ solid, padded: solid.clone().expandByScalar(CLEARANCE) }));
    this.heightAt = heightAt;
    this.yaw = Math.PI;
    this.pitch = 0.28;
    this.lookBack = false;
    this.driving = false;
    this.focus = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.hit = new THREE.Vector3();
    this.ray = new THREE.Ray();
    this.distance = settings.cameraDistance;
    this.currentDistance = this.distance;
    this.initialised = false;
    this.sinceLook = Infinity;
    this.followHeading = null;
    this.followStrength = 0;
  }

  // Each frame: the heading the player (or their car) is moving along, and how strongly to follow
  // it (0 standing still, 1 moving at speed). null stops following (inspector, demo tour).
  follow(heading, strength = 1) {
    this.followHeading = heading;
    this.followStrength = THREE.MathUtils.clamp(strength, 0, 1);
  }

  setEnvironment(blockers, heightAt) {
    const previous = { blockers: this.blockers, heightAt: this.heightAt };
    this.blockers = blockers.map((solid) => ({ solid, padded: solid.clone().expandByScalar(CLEARANCE) }));
    this.heightAt = heightAt;
    this.initialised = false;
    return previous;
  }

  get facingYaw() {
    return this.yaw + (this.lookBack ? Math.PI : 0);
  }

  look(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (Math.abs(dx) + Math.abs(dy) > 1.5) this.sinceLook = 0;
    this.yaw = wrap(this.yaw - dx * 0.0026 * this.settings.sensitivityX);
    const pitchStep = (this.settings.invertY ? -dy : dy) * 0.0022 * this.settings.sensitivityY;
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitchStep, -0.38, 1.23);
  }

  setDriving(driving) {
    this.driving = driving;
  }

  update(dt, position) {
    this.target.set(position.x, position.y + (this.driving ? 1.55 : 1.42), position.z);
    if (!this.initialised || this.focus.distanceToSquared(this.target) > 64) {
      this.focus.copy(this.target);
      this.initialised = true;
    } else {
      this.focus.lerp(this.target, 1 - Math.exp(-23 * dt));
    }
    this.sinceLook += dt;
    const mode = this.driving ? 'driving' : 'walking';
    if (this.followHeading != null && this.followStrength > 0 && !this.lookBack && this.settings.cameraFollow !== false
      && this.sinceLook > FOLLOW_AFTER[mode]) {
      // Ease in over half a second after the mouse stops, then swing towards "behind".
      const ease = THREE.MathUtils.clamp((this.sinceLook - FOLLOW_AFTER[mode]) / 0.5, 0, 1);
      const k = 1 - Math.exp(-FOLLOW_RATE[mode] * this.followStrength * ease * dt);
      this.yaw = wrap(this.yaw + wrap(this.followHeading + Math.PI - this.yaw) * k);
      this.pitch += (REST_PITCH[mode] - this.pitch) * k * 0.5;
    }
    const preferredDistance = this.settings.cameraDistance * (this.driving ? 1.4 : 1);
    this.distance = THREE.MathUtils.damp(this.distance, preferredDistance, 9, dt);

    const yaw = this.facingYaw;
    const horizontal = Math.cos(this.pitch);
    this.direction.set(Math.sin(yaw) * horizontal, Math.sin(this.pitch), Math.cos(yaw) * horizontal);
    // Keep the entire camera path above the kerbs at low pitch.
    const ground = this.heightAt(this.focus.x, this.focus.z);
    this.direction.y = Math.max(this.direction.y, (ground + 0.32 - this.focus.y) / this.distance);
    this.direction.normalize();

    this.ray.set(this.focus, this.direction);
    let allowed = this.distance;
    for (const { solid, padded } of this.blockers) {
      if (!this.ray.intersectBox(padded, this.hit)) continue;
      // Adjacent walls should not trap the camera when the focus overlaps only the padding.
      if (padded.containsPoint(this.focus)) {
        if (this.ray.intersectBox(solid, this.hit)) {
          const distance = solid.containsPoint(this.focus) ? 0 : this.hit.distanceTo(this.focus);
          allowed = Math.min(allowed, Math.max(0.04, distance - CLEARANCE));
        }
      } else {
        allowed = Math.min(allowed, Math.max(0.04, this.hit.distanceTo(this.focus)));
      }
    }
    // Contract in the current frame to stay outside walls. Ease outward once clear.
    this.currentDistance = Math.min(allowed, THREE.MathUtils.damp(this.currentDistance, allowed, 7, dt));
    this.camera.position.copy(this.focus).addScaledVector(this.direction, this.currentDistance);
    this.camera.lookAt(this.focus);
    this.camera.updateMatrixWorld();
  }
}
