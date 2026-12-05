import * as THREE from 'three';
import { Person, OUTFITS } from '../characters/people.js';
import { seededRandom } from '../world/textures.js';

// Stand-in townsfolk until the Python simulation drives the NPCs. They just pick a random
// place, walk there along the pavement, hang around for a bit and go somewhere else.
// The dialogue panel labels them as scripted so nobody mistakes this for the AI.

const NAMES = ['Marisol Vega', 'Theo Okafor', 'Priya Raman', 'Dale Whitcombe', 'Lucía Ferreira', 'Kenji Mori',
  'Amara Diallo', 'Bram de Vries', 'Rosa Delgado', 'Felix Novak', 'Hana Sato', 'Omar Haddad',
  'Celeste Moreau', 'Jamal Brooks', 'Ingrid Holm', 'Rafael Cruz', 'Nadia Petrova', 'Wes Callahan'];

export function outfitsFor(count, seed) {
  const rand = seededRandom(seed);
  return Array.from({ length: count }, () => OUTFITS[Math.floor(rand() * OUTFITS.length)]);
}

class Wanderer {
  constructor(id, outfit, town, rand, castShadow) {
    this.name = NAMES[id % NAMES.length];
    this.town = town;
    this.rand = rand;
    this.body = new Person(outfit, rand, { castShadow, height: 0.94 + rand() * 0.12 });
    this.object3d = this.body.object3d;
    town.scene.add(this.object3d);

    this.walkSpeed = 1.1 + rand() * 0.4;
    this.lane = (rand() - 0.5) * 1.2; // keeps people from all walking on one line
    this.heading = 0;
    this.targetHeading = 0;
    this.speed = 0;
    this.route = [];
    this.pause = rand() * 3;
    this.chatTime = 0;
    this.doing = 'standing around';

    const spots = town.layout.destinations;
    const home = town.nav.nodes[spots[Math.floor(rand() * spots.length)].node];
    this.object3d.position.set(home.x + (rand() - 0.5) * 2, town.heightAt(home.x, home.z), home.z + (rand() - 0.5) * 2);
  }

  goSomewhere() {
    const { nav, layout } = this.town;
    const pos = this.object3d.position;
    const place = layout.destinations[Math.floor(this.rand() * layout.destinations.length)];
    this.route = nav.path(nav.nearest(pos.x, pos.z), place.node).map((id) => new THREE.Vector3(nav.nodes[id].x, 0, nav.nodes[id].z));
    // Shift each leg sideways by this person's lane; the doorway itself stays put.
    for (let i = 0; i < this.route.length - 1; i++) {
      const a = this.route[i], b = this.route[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      a.x += (-dz / len) * this.lane;
      a.z += (dx / len) * this.lane;
    }
    this.place = place;
    this.doing = `walking to ${place.name}`;
  }

  update(dt, player) {
    const pos = this.object3d.position;
    let wantedSpeed = 0;

    if (this.chatTime > 0) {
      this.chatTime -= dt;
      this.targetHeading = Math.atan2(player.position.x - pos.x, player.position.z - pos.z);
      if (this.chatTime <= 0) this.body.setTalking(false);
    } else if (this.pause > 0) {
      this.pause -= dt;
      if (this.pause <= 0) this.goSomewhere();
    } else if (this.route.length) {
      const next = this.route[0];
      const dx = next.x - pos.x, dz = next.z - pos.z;
      if (Math.hypot(dx, dz) < 0.5) {
        this.route.shift();
        if (!this.route.length) {
          this.pause = 4 + this.rand() * 8;
          this.doing = `hanging around ${this.place.name}`;
        }
      } else {
        wantedSpeed = this.walkSpeed;
        this.targetHeading = Math.atan2(dx, dz);
      }
    } else {
      this.pause = 0.5;
    }

    // Step aside if the player walks into us.
    const ax = pos.x - player.position.x, az = pos.z - player.position.z;
    const gap = Math.hypot(ax, az);
    if (gap < 0.8 && gap > 1e-4) {
      pos.x += (ax / gap) * (0.8 - gap);
      pos.z += (az / gap) * (0.8 - gap);
    }

    this.speed = THREE.MathUtils.lerp(this.speed, wantedSpeed, 1 - Math.exp(-6 * dt));
    const turn = this.targetHeading - this.heading;
    this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-8 * dt));
    pos.x += Math.sin(this.heading) * this.speed * dt;
    pos.z += Math.cos(this.heading) * this.speed * dt;
    pos.y = THREE.MathUtils.lerp(pos.y, this.town.heightAt(pos.x, pos.z), 1 - Math.exp(-15 * dt));
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, this.speed);
  }

  chat() {
    this.chatTime = 5;
    this.body.setTalking(true);
  }
}

export class Wanderers {
  constructor(town, outfits, castShadow, seed = 2026) {
    const rand = seededRandom(seed);
    this.people = outfits.map((outfit, i) => new Wanderer(i, outfit, town, rand, castShadow));
  }

  update(dt, player) {
    for (const person of this.people) person.update(dt, player);
    // Nudge apart anyone standing inside someone else. n^2, but n is small.
    const room = 0.75;
    for (let i = 0; i < this.people.length; i++) {
      const a = this.people[i].object3d.position;
      for (let j = i + 1; j < this.people.length; j++) {
        const b = this.people[j].object3d.position;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d >= room) continue;
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        const push = (room - d) / 2;
        a.x -= nx * push; a.z -= nz * push;
        b.x += nx * push; b.z += nz * push;
      }
    }
  }

  colliders() {
    return this.people.map((p) => ({ x: p.object3d.position.x, z: p.object3d.position.z, r: 0.3 }));
  }

  nearest(pos, within) {
    let best = null, bestDist = within;
    for (const p of this.people) {
      const d = p.object3d.position.distanceTo(pos);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    return best;
  }
}
