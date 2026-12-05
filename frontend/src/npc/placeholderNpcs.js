// PHASE 2 PLACEHOLDER NPCs — scripted wanderers, NOT AI.
// They pick random destinations and walk the nav graph so the vertical slice can be
// judged for animation, navigation and performance. In Phase 3 the authoritative Python
// simulation (needs, personality, RL policy) replaces this module via WebSockets, and the
// dashboard labels every NPC with its controller type.
import * as THREE from 'three';
import { Humanoid, randomAppearance } from '../characters/humanoid.js';

const NAMES = ['Marisol Vega', 'Theo Okafor', 'Priya Raman', 'Dale Whitcombe', 'Lucía Ferreira', 'Kenji Mori',
  'Amara Diallo', 'Bram de Vries', 'Rosa Delgado', 'Felix Novak', 'Hana Sato', 'Omar Haddad'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class PlaceholderNpc {
  constructor(id, scene, nav, destinations, rand, castShadow, heightAt) {
    this.id = id;
    this.name = NAMES[id % NAMES.length];
    this.nav = nav;
    this.destinations = destinations;
    this.rand = rand;
    this.heightAt = heightAt;
    this.avatar = new Humanoid(randomAppearance(rand), { castShadow });
    this.object3d = this.avatar.object3d;
    scene.add(this.object3d);
    this.walkSpeed = 1.15 + rand() * 0.45;
    this.lane = (rand() - 0.5) * 1.2; // lateral offset so NPCs don't share one line
    this.heading = 0;
    this.speed = 0;
    this.waypoints = [];
    this.wait = rand() * 3;
    this.interactTimer = 0;
    this.activity = 'idle';
    const start = nav.nodes[destinations[Math.floor(rand() * destinations.length)].node];
    this.object3d.position.set(start.x, heightAt(start.x, start.z), start.z);
  }

  pickDestination() {
    const pos = this.object3d.position;
    const dest = this.destinations[Math.floor(this.rand() * this.destinations.length)];
    const ids = this.nav.path(this.nav.nearest(pos.x, pos.z), dest.node);
    this.waypoints = ids.map((id) => {
      const n = this.nav.nodes[id];
      return new THREE.Vector3(n.x, 0, n.z);
    });
    // Apply the lane offset perpendicular to each segment (not to the final door point).
    for (let i = 0; i < this.waypoints.length - 1; i++) {
      const a = this.waypoints[i], b = this.waypoints[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      a.x += (-dz / len) * this.lane;
      a.z += (dx / len) * this.lane;
    }
    this.destination = dest;
    this.activity = `walking to ${dest.name}`;
  }

  faceTowards(x, z) {
    this.targetHeading = Math.atan2(x - this.object3d.position.x, z - this.object3d.position.z);
  }

  update(dt, player) {
    const pos = this.object3d.position;
    let targetSpeed = 0;
    this.targetHeading = this.targetHeading ?? this.heading;
    if (this.interactTimer > 0) {
      this.interactTimer -= dt;
      this.faceTowards(player.position.x, player.position.z);
      this.activity = 'talking with you';
      if (this.interactTimer <= 0) this.avatar.setTalking(false);
    } else if (this.wait > 0) {
      this.wait -= dt;
      if (this.wait <= 0) this.pickDestination();
    } else if (this.waypoints.length) {
      const wp = this.waypoints[0];
      const dx = wp.x - pos.x, dz = wp.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.5) {
        this.waypoints.shift();
        if (!this.waypoints.length) {
          this.wait = 4 + this.rand() * 8;
          this.activity = `pausing at ${this.destination.name}`;
        }
      } else {
        targetSpeed = this.walkSpeed;
        this.targetHeading = Math.atan2(dx, dz);
      }
    } else {
      this.wait = 0.5;
    }

    // Give way to the player.
    const px = pos.x - player.position.x, pz = pos.z - player.position.z;
    const pd = Math.hypot(px, pz);
    if (pd < 0.8 && pd > 1e-4) {
      pos.x += (px / pd) * (0.8 - pd);
      pos.z += (pz / pd) * (0.8 - pd);
    }

    this.speed = THREE.MathUtils.lerp(this.speed, targetSpeed, 1 - Math.exp(-6 * dt));
    let delta = this.targetHeading - this.heading;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    this.heading += delta * (1 - Math.exp(-8 * dt));
    pos.x += Math.sin(this.heading) * this.speed * dt;
    pos.z += Math.cos(this.heading) * this.speed * dt;
    pos.y = THREE.MathUtils.lerp(pos.y, this.heightAt(pos.x, pos.z), 1 - Math.exp(-15 * dt));
    this.object3d.rotation.y = this.heading;
    this.avatar.update(dt, this.speed);
  }

  interact() {
    this.interactTimer = 5;
    this.avatar.setTalking(true);
  }
}

export class PlaceholderNpcManager {
  constructor(scene, layout, nav, count, castShadow, heightAt, seed = 2026) {
    const rand = mulberry32(seed);
    const destinations = layout.destinations;
    this.npcs = Array.from({ length: count }, (_, i) => new PlaceholderNpc(i, scene, nav, destinations, rand, castShadow, heightAt));
  }

  update(dt, player) {
    for (const npc of this.npcs) npc.update(dt, player);
    // Pairwise separation so NPCs never overlap (O(n^2) is fine for <= 60 placeholders).
    const minDist = 0.75;
    for (let i = 0; i < this.npcs.length; i++) {
      const a = this.npcs[i].object3d.position;
      for (let j = i + 1; j < this.npcs.length; j++) {
        const b = this.npcs[j].object3d.position;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d < minDist) {
          const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
          const push = (minDist - d) / 2;
          a.x -= nx * push; a.z -= nz * push;
          b.x += nx * push; b.z += nz * push;
        }
      }
    }
  }

  /** Circles the player collides with. */
  colliders() {
    return this.npcs.map((n) => ({ x: n.object3d.position.x, z: n.object3d.position.z, r: 0.3 }));
  }

  nearest(pos, maxDist) {
    let best = null, bd = maxDist;
    for (const n of this.npcs) {
      const d = n.object3d.position.distanceTo(pos);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
}
