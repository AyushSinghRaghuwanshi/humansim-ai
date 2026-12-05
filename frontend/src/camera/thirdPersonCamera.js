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
  }

  get facingYaw() {
    return this.yaw + (this.lookBack ? Math.PI : 0);
  }

  look(dx, dy) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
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
