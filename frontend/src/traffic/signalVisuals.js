import * as THREE from 'three';

// A pole on each corner of every junction, with one head facing each road. Three instanced
// meshes cover the whole town; the lamp colours are only rewritten when a light changes.

const CORNER = 7.4; // metres from the junction centre, near the back of the pavement
const LIT = { red: new THREE.Color('#ff2a1f'), amber: new THREE.Color('#ffb21a'), green: new THREE.Color('#2bff6a') };
const DIM = { red: new THREE.Color('#2a0a08'), amber: new THREE.Color('#2a1d06'), green: new THREE.Color('#062a12') };
const LAMPS = ['red', 'amber', 'green'];

export class SignalVisuals {
  constructor(scene, signals, heightAt) {
    this.signals = signals;
    this.seen = -1;
    const heads = [];
    const corners = [];
    for (const j of signals.list) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const x = j.x + sx * CORNER, z = j.z + sz * CORNER;
        const y = heightAt(x, z);
        corners.push({ x, y, z });
        // One head faces traffic coming along z on this side, the other traffic along x.
        heads.push({ j, axis: 'ns', x, y, z, fx: 0, fz: sz });
        heads.push({ j, axis: 'ew', x, y, z, fx: sx, fz: 0 });
      }
    }
    this.heads = heads;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);

    const metal = new THREE.MeshStandardMaterial({ color: '#2b2f33', roughness: 0.6, metalness: 0.4 });
    this.poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.09, 3.9, 8).translate(0, 1.95, 0), metal, corners.length);
    corners.forEach((c, i) => this.poles.setMatrixAt(i, m.makeTranslation(c.x, c.y, c.z)));

    this.housings = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.9, 0.26), metal, heads.length);
    this.lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshBasicMaterial({ toneMapped: false }),
      heads.length * 3);
    heads.forEach((h, i) => {
      const yaw = Math.atan2(h.fx, h.fz);
      q.setFromAxisAngle(up, yaw);
      const base = new THREE.Vector3(h.x + h.fx * 0.2, h.y + 3.3, h.z + h.fz * 0.2);
      this.housings.setMatrixAt(i, m.compose(base, q, one));
      LAMPS.forEach((_, k) => {
        const p = base.clone().add(new THREE.Vector3(h.fx * 0.13, 0.27 - k * 0.27, h.fz * 0.13));
        this.lamps.setMatrixAt(i * 3 + k, m.compose(p, q, one));
        this.lamps.setColorAt(i * 3 + k, DIM[LAMPS[k]]);
      });
    });
    for (const mesh of [this.poles, this.housings, this.lamps]) {
      mesh.castShadow = mesh !== this.lamps;
      mesh.receiveShadow = false;
      scene.add(mesh);
    }
    this.update();
  }

  update() {
    if (this.signals.version === this.seen) return;
    this.seen = this.signals.version;
    this.heads.forEach((h, i) => {
      const light = this.signals.light(h.j.id, h.axis);
      LAMPS.forEach((name, k) => this.lamps.setColorAt(i * 3 + k, name === light ? LIT[name] : DIM[name]));
    });
    // A town with no signals (Coventry is pedestrian only) has no lamp colours to update.
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
  }
}
