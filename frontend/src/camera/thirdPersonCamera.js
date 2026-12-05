// Over-the-shoulder camera. Follows the player smoothly and pulls in when a wall gets
// between them.
import * as THREE from 'three';

export class ThirdPersonCamera {
  constructor(camera, domElement, blockers) {
    this.camera = camera;
    this.dom = domElement;
    this.blockers = blockers;
    this.yaw = Math.PI; // looking toward +Z initially
    this.pitch = 0.32;
    this.distance = 5.2;
    this.targetDistance = 5.2;
    this.currentDistance = 5.2;
    this.focus = new THREE.Vector3();
    this.raycaster = new THREE.Raycaster();
    this.locked = false;
    this.override = null; // {position, lookAt} for spectator/overhead modes later

    // Pointer lock when the page allows it; click-and-drag look as a fallback
    // (embedded previews and some browsers refuse pointer lock).
    this.dragging = false;
    domElement.addEventListener('mousedown', () => {
      this.dragging = true;
      if (!this.locked) Promise.resolve(domElement.requestPointerLock?.()).catch(() => {});
    });
    window.addEventListener('mouseup', () => { this.dragging = false; });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === domElement;
    });
    this.sinceMouse = 99;
    this.focusHeight = 1.55;
    document.addEventListener('mousemove', (e) => {
      if (!this.locked && !this.dragging) return;
      this.sinceMouse = 0;
      this.yaw -= e.movementX * 0.0026;
      this.pitch = THREE.MathUtils.clamp(this.pitch + e.movementY * 0.0022, -0.35, 1.25);
    });
    domElement.addEventListener('wheel', (e) => {
      this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + e.deltaY * 0.004, 2.2, 14);
    }, { passive: true });
  }

  // On foot or in a car: a car gets a higher, further-back view.
  setDriving(on) {
    this.driving = on;
    this.targetDistance = on ? 7.5 : 5.2;
    this.focusHeight = on ? 1.6 : 1.55;
  }

  // `behind`: when driving, the car's heading; the camera swings round behind it unless
  // you've moved the mouse recently.
  update(dt, playerPos, behind = null) {
    this.sinceMouse += dt;
    if (behind != null && this.sinceMouse > 1.2) {
      const want = behind + Math.PI;
      const diff = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      this.yaw += diff * (1 - Math.exp(-3 * dt));
      this.pitch = THREE.MathUtils.lerp(this.pitch, 0.22, 1 - Math.exp(-2 * dt));
    }
    const desiredFocus = new THREE.Vector3(playerPos.x, playerPos.y + this.focusHeight, playerPos.z);
    this.focus.lerp(desiredFocus, 1 - Math.exp(-14 * dt));
    this.distance = THREE.MathUtils.lerp(this.distance, this.targetDistance, 1 - Math.exp(-8 * dt));

    const dir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    // Pull the camera in front of any building between it and the player.
    this.raycaster.set(this.focus, dir);
    this.raycaster.far = this.distance;
    const hit = this.raycaster.intersectObjects(this.blockers, false)[0];
    const allowed = hit ? Math.max(1.0, hit.distance - 0.35) : this.distance;
    const lambda = allowed < this.currentDistance ? 30 : 5;
    this.currentDistance = THREE.MathUtils.lerp(this.currentDistance, allowed, 1 - Math.exp(-lambda * dt));

    const pos = this.focus.clone().addScaledVector(dir, this.currentDistance);
    pos.y = Math.max(pos.y, playerPos.y + 0.4);
    this.camera.position.copy(pos);
    // Over-the-shoulder offset to the right.
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.camera.position.addScaledVector(right, 0.45);
    this.camera.lookAt(this.focus.clone().addScaledVector(right, 0.45));
  }
}
