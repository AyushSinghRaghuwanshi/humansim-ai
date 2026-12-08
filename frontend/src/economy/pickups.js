import * as THREE from 'three';
import { formatPrice, PICKUP_RANGE, PICKUP_LIFETIME } from './rules.js';

// Cash lying on the ground: a little green bundle that bobs and spins until you walk over
// it. Knocked-out people drop whatever they were carrying.

export class Pickups {
  constructor(scene, wallet, sounds, hud) {
    this.scene = scene;
    this.wallet = wallet;
    this.sounds = sounds;
    this.hud = hud;
    this.items = [];
    this.notes = new THREE.BoxGeometry(0.34, 0.1, 0.17);
    this.band = new THREE.BoxGeometry(0.06, 0.105, 0.175);
    this.material = new THREE.MeshStandardMaterial({
      color: '#3fae5a', emissive: '#1f8a3c', emissiveIntensity: 0.6, roughness: 0.6,
    });
    this.bandMaterial = new THREE.MeshStandardMaterial({ color: '#f2e6b8', roughness: 0.7 });
    this.time = 0;
  }

  drop(where, amount) {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.notes, this.material), new THREE.Mesh(this.band, this.bandMaterial));
    group.position.set(where.x + 0.4, where.y + 0.35, where.z + 0.2);
    group.scale.setScalar(1.4);
    this.scene.add(group);
    this.items.push({ object: group, amount, age: 0, y: where.y + 0.35 });
  }

  update(dt, collector, canCollect) {
    this.time += dt;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.age += dt;
      item.object.rotation.y += dt * 2.2;
      item.object.position.y = item.y + Math.sin(this.time * 3 + i) * 0.08;
      const near = Math.hypot(item.object.position.x - collector.x, item.object.position.z - collector.z) < PICKUP_RANGE;
      if ((near && canCollect) || item.age > PICKUP_LIFETIME) {
        if (near && canCollect) {
          this.wallet.earn(item.amount);
          this.sounds.cash?.();
          this.hud.showNotice(`Picked up ${formatPrice(item.amount)}`);
        }
        this.scene.remove(item.object);
        this.items.splice(i, 1);
      }
    }
  }

  // For the minimap.
  get spots() {
    return this.items.map((i) => ({ x: i.object.position.x, z: i.object.position.z }));
  }
}
