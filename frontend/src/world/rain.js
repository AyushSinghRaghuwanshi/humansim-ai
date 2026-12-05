import * as THREE from 'three';

// Rain shower around the camera: short falling streaks drawn as one LineSegments object, so a
// shower costs one draw call. Shown while the town's rain event lasts (npc/townEvents.js).
const AREA = 60;
const HEIGHT = 30;
const FALL = 22; // m/s
const STREAK = 0.6;

export class Rain {
  constructor(scene, quality) {
    this.count = quality.name === 'low' ? 700 : quality.name === 'medium' ? 1400 : 2200;
    this.drops = new Float32Array(this.count * 3);
    for (let i = 0; i < this.count; i++) {
      this.drops[i * 3] = (Math.random() - 0.5) * AREA;
      this.drops[i * 3 + 1] = Math.random() * HEIGHT;
      this.drops[i * 3 + 2] = (Math.random() - 0.5) * AREA;
    }
    this.positions = new Float32Array(this.count * 6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xaebfd0, transparent: true, opacity: 0, depthWrite: false }));
    this.lines.frustumCulled = false;
    this.lines.visible = false;
    scene.add(this.lines);
    this.strength = 0;
  }

  update(dt, raining, centre) {
    this.strength = THREE.MathUtils.clamp(this.strength + (raining ? dt : -dt) / 3, 0, 1);
    this.lines.visible = this.strength > 0.01;
    if (!this.lines.visible) return;
    this.lines.material.opacity = 0.45 * this.strength;
    const p = this.positions;
    for (let i = 0; i < this.count; i++) {
      const j = i * 3;
      this.drops[j + 1] -= FALL * dt;
      if (this.drops[j + 1] < 0) this.drops[j + 1] += HEIGHT;
      const x = centre.x + this.drops[j], y = centre.y - 4 + this.drops[j + 1], z = centre.z + this.drops[j + 2];
      p.set([x, y, z, x + 0.05, y + STREAK, z], i * 6);
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
  }
}
