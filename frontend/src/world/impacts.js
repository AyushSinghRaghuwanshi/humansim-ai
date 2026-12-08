import * as THREE from 'three';

// Crash feel: spark bursts, camera shake, cars that jolt when hit, and lamp posts that topple.
// All of it is presentation plus a little gameplay (a knocked post stops blocking, a hit car
// stops for a moment). Nothing here feeds the residents' observations.

const SPARKS = 160;
const GRAVITY = 9.8;
const POST_HEIGHT = 5.6;
const RESPAWN_SECONDS = 120;
const clamp = THREE.MathUtils.clamp;

export class Sparks {
  constructor(scene) {
    this.position = new Float32Array(SPARKS * 3);
    this.velocity = new Float32Array(SPARKS * 3);
    this.life = new Float32Array(SPARKS);
    this.next = 0;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: '#ffc46b', size: 0.09, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
    this.active = 0;
  }

  // A cone of sparks thrown away from the contact along `normal` (x/z), more for harder hits.
  burst(at, normal, strength = 1, rand = Math.random) {
    const n = Math.round(clamp(strength, 0.2, 2) * 28);
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % SPARKS;
      const spread = (rand() - 0.5) * 1.6;
      const speed = (2.5 + rand() * 4.5) * clamp(strength, 0.4, 1.6);
      const cos = Math.cos(spread), sin = Math.sin(spread);
      const nx = normal.x * cos - normal.z * sin, nz = normal.x * sin + normal.z * cos;
      this.position.set([at.x, at.y ?? 0.5, at.z], i * 3);
      this.velocity.set([nx * speed, 1 + rand() * 3, nz * speed], i * 3);
      this.life[i] = 0.35 + rand() * 0.45;
    }
    this.points.visible = true;
    this.active = 1;
  }

  update(dt) {
    if (!this.active) return;
    let alive = 0;
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const p = i * 3;
      if (this.life[i] <= 0) { this.position[p + 1] = -100; continue; }
      alive++;
      this.velocity[p + 1] -= GRAVITY * dt;
      for (let a = 0; a < 3; a++) this.position[p + a] += this.velocity[p + a] * dt;
      if (this.position[p + 1] < 0.02) { this.position[p + 1] = 0.02; this.velocity[p + 1] *= -0.3; this.velocity[p] *= 0.6; this.velocity[p + 2] *= 0.6; }
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    if (!alive) { this.active = 0; this.points.visible = false; }
  }
}

export class BonnetSmoke {
  constructor(scene) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    const cloud = context.createRadialGradient(32, 32, 2, 32, 32, 30);
    cloud.addColorStop(0, '#777c7f');
    cloud.addColorStop(1, '#777c7f00');
    context.fillStyle = cloud;
    context.fillRect(0, 0, 64, 64);
    const map = new THREE.CanvasTexture(canvas);
    this.puffs = Array.from({ length: 24 }, () => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, left: 0 };
    });
    this.next = 0;
    this.delay = 0;
  }

  update(dt, cars, focus) {
    this.delay -= dt;
    if (this.delay <= 0) {
      this.delay = 0.16;
      for (const car of cars) {
        if (!(car.damage > 0.24) || car.position.distanceToSquared(focus) > 35 ** 2) continue;
        const puff = this.puffs[this.next];
        this.next = (this.next + 1) % this.puffs.length;
        const nose = car.length * 0.29;
        puff.sprite.position.set(car.position.x + Math.sin(car.heading) * nose, 0.9,
          car.position.z + Math.cos(car.heading) * nose);
        puff.left = 2.1;
        puff.sprite.visible = true;
      }
    }
    for (const puff of this.puffs) {
      if (puff.left <= 0) continue;
      puff.left -= dt;
      puff.sprite.visible = puff.left > 0;
      puff.sprite.position.y += dt * 0.65;
      puff.sprite.position.x += dt * 0.12;
      puff.sprite.scale.setScalar(0.35 + (2.1 - puff.left) * 0.55);
      puff.sprite.material.opacity = Math.max(0, puff.left / 2.1) * 0.5;
    }
  }
}

// Short, decaying camera shake; call apply() after the camera has been placed this frame.
export class Shake {
  constructor() { this.amount = 0; this.time = 0; this.offset = new THREE.Vector3(); }
  add(strength) { this.amount = Math.min(0.6, this.amount + strength); }
  apply(camera, dt) {
    if (this.amount < 0.002) return;
    this.time += dt;
    const a = this.amount;
    this.offset.set(Math.sin(this.time * 61) * a, Math.sin(this.time * 47 + 1) * a * 0.7, Math.sin(this.time * 53 + 2) * a);
    camera.position.add(this.offset);
    camera.rotation.z += Math.sin(this.time * 37) * a * 0.05;
    camera.updateMatrixWorld();
    this.amount *= Math.exp(-7 * dt);
  }
}

// Lamp posts that can be knocked down. Each standing post is one instance in the props'
// instanced meshes; a knocked post hides its instances, stops colliding and is replaced by a
// falling copy that pivots about its base until it lies on the pavement. Posts come back after
// a couple of minutes, when the player is not looking at the spot.
export class Breakables {
  constructor(scene, lamps, groundY = 0) {
    this.scene = scene;
    this.lamps = lamps; // { items, circles, meshes: [InstancedMesh], geometry, material }
    this.groundY = groundY;
    this.fallen = [];
    this.matrix = new THREE.Matrix4();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.saved = lamps ? lamps.meshes.map((mesh) => lamps.items.map((_, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m; })) : [];
  }

  // A vehicle at `pos` moving at `speed` (m/s) along `dir`: knock over any post its bumper touches.
  // Returns the number knocked over.
  collide(pos, radius, speed, dir) {
    if (!this.lamps || Math.abs(speed) < 4.5) return 0;
    let hits = 0;
    for (const [i, c] of this.lamps.circles.entries()) {
      if (c.down || Math.abs(c.x - pos.x) > radius + 1 || Math.abs(c.z - pos.z) > radius + 1) continue;
      if (Math.hypot(c.x - pos.x, c.z - pos.z) > radius + c.r + 0.15) continue;
      this.knock(i, dir, Math.abs(speed));
      hits++;
    }
    return hits;
  }

  knock(i, dir, speed) {
    const c = this.lamps.circles[i];
    const item = this.lamps.items[i];
    c.down = true;
    for (const mesh of this.lamps.meshes) { mesh.setMatrixAt(i, this.zero); mesh.instanceMatrix.needsUpdate = true; }
    const pivot = new THREE.Group();
    pivot.position.set(item.x, this.groundY, item.z);
    const post = new THREE.Mesh(this.lamps.geometry, this.lamps.material);
    post.rotation.y = item.rotation;
    post.scale.setScalar(item.scale ?? 1);
    post.castShadow = true;
    pivot.add(post);
    // Fall away from the car: rotate about the horizontal axis perpendicular to the push.
    const axis = new THREE.Vector3(dir.z, 0, -dir.x).normalize();
    this.scene.add(pivot);
    this.fallen.push({ i, pivot, axis, angle: 0, spin: clamp(speed / 8, 0.6, 2.2), down: 0, settled: false });
  }

  update(dt, viewer) {
    for (const f of this.fallen) {
      if (!f.settled) {
        // A rigid rod hinged at its base: angular acceleration (3g / 2L) sin(angle).
        f.spin += (3 * GRAVITY / (2 * POST_HEIGHT)) * Math.sin(f.angle + 0.05) * dt;
        f.angle += f.spin * dt;
        if (f.angle >= Math.PI / 2 - 0.04) {
          f.angle = Math.PI / 2 - 0.04;
          f.spin = -f.spin * 0.18; // a small bounce
          if (Math.abs(f.spin) < 0.15) f.settled = true;
        }
        f.pivot.quaternion.setFromAxisAngle(f.axis, f.angle);
      }
      f.down += dt;
    }
    for (let k = this.fallen.length - 1; k >= 0; k--) {
      const f = this.fallen[k];
      const c = this.lamps.circles[f.i];
      if (f.down < RESPAWN_SECONDS || (viewer && Math.hypot(viewer.x - c.x, viewer.z - c.z) < 60)) continue;
      this.scene.remove(f.pivot);
      c.down = false;
      this.lamps.meshes.forEach((mesh, m) => { mesh.setMatrixAt(f.i, this.saved[m][f.i]); mesh.instanceMatrix.needsUpdate = true; });
      this.fallen.splice(k, 1);
    }
  }
}
