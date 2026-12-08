import * as THREE from 'three';
import { Wanderer } from '../npc/wanderers.js';
import { OUTFITS } from '../characters/people.js';
import { deliveryPay, formatPrice, racePay, BOUNTY_PAY } from '../economy/rules.js';

// Small jobs that pay. Each one starts at a glowing pink marker:
//   Deliveries  outside a café: take a parcel across town before the clock runs out.
//   Street race on a junction:  drive through the checkpoints in time (you need a car).
//   Bounty      at the police station: find a wanted man and knock him out.
// Fail by running out of time, getting arrested or getting knocked out.

const GIVER_RANGE = 2.2;
const DROP_RANGE = 3;
const CHECKPOINT_RANGE = 8;
const COLOURS = { giver: '#ff3fa4', goal: '#ffd84a', checkpoint: '#29e3e0', target: '#ff4040' };

function beacon(colour, radius = 1.2, height = 30) {
  const group = new THREE.Group();
  const glow = new THREE.MeshBasicMaterial({
    color: colour, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide, // invisible from inside
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 24, 1, true), glow);
  beam.position.y = height / 2;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.08, 8, 40).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: colour }));
  ring.position.y = 0.25;
  group.add(beam, ring);
  group.renderOrder = 3;
  return group;
}

export class Missions {
  constructor({ town, player, driving, npcs, wallet, hud, sounds, police, castShadow, rand }) {
    Object.assign(this, { town, player, driving, npcs, wallet, hud, sounds, police, castShadow, rand });
    this.layout = town.layout;
    this.active = null;
    this.cooldown = 0;
    this.junctions = this.findJunctions();
    this.givers = this.placeGivers();
  }

  findJunctions() {
    if (this.layout.source) return [];
    const xs = this.layout.roads.filter((r) => r.axis === 'z').map((r) => r.center);
    const zs = this.layout.roads.filter((r) => r.axis === 'x').map((r) => r.center);
    return xs.flatMap((x) => zs.map((z) => ({ x, z })));
  }

  placeGivers() {
    const { layout } = this;
    const nodeAt = (dest) => this.town.nav.nodes[dest.node];
    const cafe = layout.destinations.find((d) => d.name.includes('Café')) ?? layout.destinations[0];
    const station = layout.buildings.find((b) => b.kind === 'police');
    const cafeSpot = nodeAt(cafe);
    // The race starts at the junction nearest the café, so all three are easy to find.
    const givers = [
      { kind: 'delivery', title: 'Deliveries', x: cafeSpot.x, z: cafeSpot.z, from: cafe.name },
    ];
    if (this.junctions.length) {
      const start = this.junctions.reduce((best, j) => (
        Math.hypot(j.x - cafeSpot.x, j.z - cafeSpot.z) < Math.hypot(best.x - cafeSpot.x, best.z - cafeSpot.z) ? j : best));
      givers.push({ kind: 'race', title: 'Street race', x: start.x, z: start.z });
    }
    if (station) givers.push({ kind: 'bounty', title: 'Bounty', x: station.entrance.x, z: station.entrance.z });
    for (const g of givers) {
      g.marker = beacon(COLOURS.giver, g.kind === 'race' ? 3 : 1.1);
      g.marker.position.set(g.x, this.town.heightAt(g.x, g.z), g.z);
      this.town.scene.add(g.marker);
    }
    return givers;
  }

  where() {
    return this.driving.driving ? this.driving.car.position : this.player.position;
  }

  nearGiver() {
    if (this.active || this.cooldown > 0 || this.player.arrested) return null;
    const p = this.where();
    return this.givers.find((g) => Math.hypot(g.x - p.x, g.z - p.z) < (g.kind === 'race' ? 6 : GIVER_RANGE)) ?? null;
  }

  // E pressed. Returns true if it started a job (so E doesn't also talk to someone).
  interact() {
    const giver = this.nearGiver();
    if (!giver) return false;
    if (giver.kind === 'race' && !this.driving.driving) {
      this.hud.showNotice('You need a car for this one');
      return true;
    }
    this[`start_${giver.kind}`](giver);
    this.sounds.chime?.();
    return true;
  }

  start_delivery(giver) {
    const candidates = this.layout.destinations.filter((d) => {
      if (!d.building) return false;
      const n = this.town.nav.nodes[d.node];
      const dist = Math.hypot(n.x - giver.x, n.z - giver.z);
      return dist > 140 && dist < 380;
    });
    const dest = candidates[Math.floor(this.rand() * candidates.length)];
    const spot = this.town.nav.nodes[dest.node];
    const distance = Math.hypot(spot.x - giver.x, spot.z - giver.z);
    const goal = this.addMarker(spot, COLOURS.goal, 1.4);
    this.active = {
      kind: 'delivery', goal, spot, distance, left: Math.round(distance / 3.6 + 25),
      objective: `Take the parcel from ${giver.from} to ${dest.name}`,
    };
    this.hud.showBig('Delivery', `Get the parcel to ${dest.name}`);
  }

  start_race(giver) {
    // A random run between neighbouring junctions, never doubling straight back.
    const route = [];
    let at = this.junctions.find((j) => j.x === giver.x && j.z === giver.z);
    let prev = null;
    for (let i = 0; i < 6; i++) {
      const next = this.junctions.filter((j) => j !== prev && j !== at
        && ((j.x === at.x && Math.abs(j.z - at.z) <= 81) || (j.z === at.z && Math.abs(j.x - at.x) <= 81)));
      prev = at;
      at = next[Math.floor(this.rand() * next.length)];
      route.push(at);
    }
    let length = Math.hypot(route[0].x - giver.x, route[0].z - giver.z);
    for (let i = 1; i < route.length; i++) length += Math.hypot(route[i].x - route[i - 1].x, route[i].z - route[i - 1].z);
    this.active = {
      kind: 'race', route, index: 0, left: Math.round(length / 13 + 12), goal: null,
      objective: 'Drive through the checkpoints',
    };
    this.nextCheckpoint();
    this.hud.showBig('Street race', 'Hit every checkpoint before time runs out');
  }

  nextCheckpoint() {
    const a = this.active;
    if (a.goal) this.town.scene.remove(a.goal);
    const spot = a.route[a.index];
    a.spot = spot;
    a.goal = this.addMarker(spot, COLOURS.checkpoint, 4.5);
    a.objective = `Checkpoint ${a.index + 1} of ${a.route.length}`;
  }

  start_bounty() {
    const { nav } = this.town;
    const from = this.player.position;
    let node = null;
    for (let i = 0; i < 40 && !node; i++) {
      const n = nav.nodes[Math.floor(this.rand() * nav.nodes.length)];
      const d = Math.hypot(n.x - from.x, n.z - from.z);
      if (d > 90 && d < 220) node = n;
    }
    node ??= nav.nodes[0];
    const outfits = OUTFITS.filter((o) => o.includes('Male_Adult'));
    const target = this.npcs.add(new Wanderer(20000 + Math.floor(this.rand() * 1000),
      outfits[Math.floor(this.rand() * outfits.length)], this.town, this.rand, this.castShadow));
    target.position.set(node.x, this.town.heightAt(node.x, node.z), node.z);
    target.name = `${target.name.split(' ')[0]} "Knuckles" ${target.name.split(' ')[1]}`;
    target.bounty = true;
    target.pinned = true;
    target.bravery = 0.95; // he'll fight back
    target.health = 150;
    target.cash = 0;
    const goal = beacon(COLOURS.target, 0.5, 6);
    this.town.scene.add(goal);
    this.active = { kind: 'bounty', target, goal, left: 240, objective: `Find ${target.name} and knock him out` };
    this.hud.showBig('Bounty', `${target.name} is wanted. Bring him down.`);
  }

  addMarker(spot, colour, radius) {
    const m = beacon(colour, radius);
    m.position.set(spot.x, this.town.heightAt(spot.x, spot.z), spot.z);
    this.town.scene.add(m);
    return m;
  }

  finish(passed, pay = 0) {
    const a = this.active;
    if (a.goal) this.town.scene.remove(a.goal);
    if (a.target) {
      a.target.bounty = false;
      a.target.pinned = false;
    }
    this.active = null;
    this.cooldown = 3;
    this.hud.setObjective(null);
    if (passed) {
      this.wallet.earn(pay);
      this.sounds.chime?.();
      this.hud.showBig('Mission passed', `+${formatPrice(pay)}`);
    } else {
      this.hud.showBig('Mission failed', a.failReason ?? '');
    }
  }

  update(dt) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    const t = performance.now() / 1000;
    const me = this.where();
    // Beams fade out as you walk into them, so they don't tint the whole screen.
    const fadeNear = (marker) => {
      const d = Math.hypot(marker.position.x - me.x, marker.position.z - me.z);
      marker.children[0].material.opacity = 0.22 * THREE.MathUtils.clamp((d - 3) / 10, 0, 1);
    };
    for (const g of this.givers) {
      g.marker.visible = !this.active;
      fadeNear(g.marker);
    }
    if (this.active?.goal) {
      this.active.goal.children[1].scale.setScalar(1 + Math.sin(t * 4) * 0.08);
      fadeNear(this.active.goal);
    }

    const a = this.active;
    if (!a) {
      const g = this.nearGiver();
      if (!g) return null;
      return g.kind === 'race' && !this.driving.driving ? `${g.title}: get a car first` : `E  start: ${g.title}`;
    }

    a.left -= dt;
    if (this.player.down || this.police.busy) {
      a.failReason = this.player.down ? 'You got knocked out' : 'You got arrested';
      this.finish(false);
      return null;
    }
    if (a.left <= 0) {
      a.failReason = 'Out of time';
      this.finish(false);
      return null;
    }
    const p = this.where();
    if (a.kind === 'delivery' && Math.hypot(a.spot.x - p.x, a.spot.z - p.z) < DROP_RANGE) {
      this.finish(true, deliveryPay(a.distance, a.left));
      return null;
    }
    if (a.kind === 'race' && Math.hypot(a.spot.x - p.x, a.spot.z - p.z) < CHECKPOINT_RANGE) {
      this.sounds.chime?.();
      a.index++;
      if (a.index >= a.route.length) {
        this.finish(true, racePay(a.left));
        return null;
      }
      a.left += 4; // a little time back for each checkpoint
      this.nextCheckpoint();
    }
    if (a.kind === 'bounty') {
      const target = a.target;
      a.goal.position.set(target.position.x, target.position.y + 2.3, target.position.z);
      if (target.state === 'down') {
        this.finish(true, BOUNTY_PAY);
        return null;
      }
    }
    this.hud.setObjective(a.objective, a.left);
    return null;
  }

  // Where to point the minimap.
  markers() {
    const a = this.active;
    if (a) {
      const spot = a.kind === 'bounty' ? a.target.position : a.spot;
      return [{ x: spot.x, z: spot.z, colour: a.kind === 'race' ? COLOURS.checkpoint : a.kind === 'bounty' ? COLOURS.target : COLOURS.goal, goal: true }];
    }
    return this.givers.map((g) => ({ x: g.x, z: g.z, colour: COLOURS.giver, letter: g.title[0] }));
  }
}
