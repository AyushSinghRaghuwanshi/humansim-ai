import * as THREE from 'three';
import { Person, OUTFITS } from '../characters/people.js';
import { seededRandom } from '../world/textures.js';
import {
  NPC_MAX_HEALTH, NPC_PUNCH_DAMAGE, KO_SECONDS, inPunchRange, reactionTo,
} from '../combat/rules.js';

// Stand-in townsfolk until the Python simulation drives the NPCs. They pick a random place,
// walk there along the pavement, hang around and go somewhere else. Hit one and they react:
// run, stand and stare, or fight back, depending on how brave they are and how much trouble
// you're already in. All of this is hand-written rules; the dialogue panel says so.

const NAMES = ['Marisol Vega', 'Theo Okafor', 'Priya Raman', 'Dale Whitcombe', 'Lucía Ferreira', 'Kenji Mori',
  'Amara Diallo', 'Bram de Vries', 'Rosa Delgado', 'Felix Novak', 'Hana Sato', 'Omar Haddad',
  'Celeste Moreau', 'Jamal Brooks', 'Ingrid Holm', 'Rafael Cruz', 'Nadia Petrova', 'Wes Callahan'];

const RADIUS = 0.3;
const NPC_PUNCH_SPEED = 1.5;
const NPC_PUNCH_COOLDOWN = 1.3;

export function outfitsFor(count, seed) {
  const rand = seededRandom(seed);
  return Array.from({ length: count }, () => OUTFITS[Math.floor(rand() * OUTFITS.length)]);
}

class Wanderer {
  constructor(id, outfit, town, rand, castShadow) {
    this.id = id;
    this.name = NAMES[id % NAMES.length];
    this.town = town;
    this.rand = rand;
    this.body = new Person(outfit, rand, { castShadow, height: 0.94 + rand() * 0.12 });
    this.object3d = this.body.object3d;
    town.scene.add(this.object3d);

    this.walkSpeed = 1.1 + rand() * 0.4;
    this.runSpeed = 3.8 + rand() * 0.8;
    this.bravery = rand();
    this.lane = (rand() - 0.5) * 1.2; // keeps people from all walking on one line
    this.heading = 0;
    this.targetHeading = 0;
    this.speed = 0;
    this.route = [];
    this.pause = rand() * 3;
    this.chatTime = 0;
    this.doing = 'standing around';

    this.health = NPC_MAX_HEALTH;
    this.state = 'wander'; // wander · flee · watch · fight · down · rising · cheer
    this.stateTime = 0;
    this.punchCooldown = 0;
    this.pendingHit = -1; // seconds until our swing connects
    this.timesHitByPlayer = 0; // remembered for the rest of the session

    const spots = town.layout.destinations;
    const home = town.nav.nodes[spots[Math.floor(rand() * spots.length)].node];
    this.object3d.position.set(home.x + (rand() - 0.5) * 2, town.heightAt(home.x, home.z), home.z + (rand() - 0.5) * 2);
  }

  get position() {
    return this.object3d.position;
  }

  get standing() {
    return this.state !== 'down' && this.state !== 'rising';
  }

  setRoute(nodeIds, lane) {
    const { nav } = this.town;
    this.route = nodeIds.map((id) => new THREE.Vector3(nav.nodes[id].x, 0, nav.nodes[id].z));
    // Shift each leg sideways by this person's lane; the end point itself stays put.
    for (let i = 0; i < this.route.length - 1; i++) {
      const a = this.route[i], b = this.route[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz) || 1;
      a.x += (-dz / len) * lane;
      a.z += (dx / len) * lane;
    }
  }

  goSomewhere() {
    const { nav, layout } = this.town;
    const pos = this.position;
    const place = layout.destinations[Math.floor(this.rand() * layout.destinations.length)];
    this.setRoute(nav.path(nav.nearest(pos.x, pos.z), place.node), this.lane);
    this.place = place;
    this.doing = `walking to ${place.name}`;
  }

  // Run along the pavement to whichever nearby spot is furthest from the danger.
  runFrom(danger) {
    const { nav } = this.town;
    const pos = this.position;
    let best = null, bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const node = nav.nodes[Math.floor(this.rand() * nav.nodes.length)];
      const fromMe = Math.hypot(node.x - pos.x, node.z - pos.z);
      if (fromMe > 70) continue;
      const score = Math.hypot(node.x - danger.x, node.z - danger.z) - fromMe * 0.3;
      if (score > bestScore) { bestScore = score; best = node; }
    }
    if (!best) best = nav.nodes[nav.nearest(pos.x, pos.z)];
    this.setRoute(nav.path(nav.nearest(pos.x, pos.z), best.id), 0);
    this.setState('flee', 10);
    this.doing = 'running away';
  }

  setState(state, duration = 0) {
    this.state = state;
    this.stateTime = duration;
    this.chatTime = 0;
    this.body.setTalking(false);
  }

  // The player punched us. Returns 'hit' or 'knockout'.
  takeHit(damage, attacker, stars) {
    if (!this.standing) return null;
    this.health = Math.max(0, this.health - damage);
    this.timesHitByPlayer++;
    // A shove away from the punch.
    const dx = this.position.x - attacker.x, dz = this.position.z - attacker.z;
    const d = Math.hypot(dx, dz) || 1;
    this.position.x += (dx / d) * 0.35;
    this.position.z += (dz / d) * 0.35;
    this.heading = this.targetHeading = Math.atan2(-dx, -dz);
    this.pendingHit = -1;

    if (this.health === 0) {
      this.setState('down', KO_SECONDS);
      this.route = [];
      this.speed = 0;
      this.body.knockDown();
      this.doing = 'out cold on the pavement';
      return 'knockout';
    }
    this.body.play('flinch', { speed: 1.5 });
    const reaction = reactionTo({ victim: true, bravery: this.bravery, health: this.health, stars });
    if (reaction === 'fight') {
      this.setState('fight', 15);
      this.doing = 'squaring up to you';
    } else {
      this.runFrom(attacker);
    }
    return 'hit';
  }

  // Someone nearby saw the player hit somebody.
  witness(where, stars) {
    if (!this.standing || this.state === 'fight' || this.state === 'flee') return;
    const distance = this.position.distanceTo(where);
    const reaction = reactionTo({ bravery: this.bravery, distance, stars, victim: false });
    if (reaction === 'flee') this.runFrom(where);
    else if (reaction === 'fight') { this.setState('fight', 12); this.doing = 'coming to help'; }
    else if (reaction === 'watch') { this.setState('watch', 6 + this.rand() * 4); this.doing = 'watching you warily'; }
  }

  update(dt, player, events) {
    const pos = this.position;
    let wantedSpeed = 0;
    this.stateTime -= dt;
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    const toPlayer = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
    const facePlayer = () => { this.targetHeading = Math.atan2(player.position.x - pos.x, player.position.z - pos.z); };

    // Our own swing connecting, part-way through the punch.
    if (this.pendingHit >= 0) {
      this.pendingHit -= dt;
      if (this.pendingHit < 0 && this.standing && inPunchRange(pos, this.heading, player.position, 1.4)) {
        player.hurt(NPC_PUNCH_DAMAGE);
        events.push({ type: 'player-hurt', by: this });
      }
    }

    switch (this.state) {
      case 'down':
        if (this.stateTime <= 0) {
          this.body.getUp();
          this.health = 40;
          this.setState('rising', 1.0);
        }
        break;
      case 'rising':
        if (this.stateTime <= 0) this.runFrom(player.position);
        break;
      case 'cheer':
        if (this.stateTime <= 0) this.setState('wander');
        break;
      case 'watch':
        facePlayer();
        if (toPlayer < 3.5) this.runFrom(player.position);
        else if (this.stateTime <= 0) this.setState('wander');
        break;
      case 'fight':
        facePlayer();
        if (player.down) {
          this.setState('cheer', this.body.moveLength('cheer'));
          this.body.play('cheer');
          this.doing = 'pleased with themself';
        } else if (this.stateTime <= 0 || toPlayer > 18) {
          this.setState('wander');
        } else if (this.health < 30) {
          this.runFrom(player.position);
        } else if (toPlayer > 1.05) {
          if (!this.body.busy) wantedSpeed = toPlayer > 4 ? this.runSpeed : 2.2;
        } else if (this.punchCooldown === 0 && !this.body.busy) {
          this.heading = this.targetHeading;
          this.body.play('punch', { speed: NPC_PUNCH_SPEED });
          this.punchCooldown = NPC_PUNCH_COOLDOWN + this.rand() * 0.5;
          this.pendingHit = this.body.moveLength('punch', NPC_PUNCH_SPEED) * 0.45;
        }
        break;
      case 'flee':
        if (this.route.length && this.stateTime > 0) {
          wantedSpeed = this.followRoute(this.runSpeed);
        } else {
          this.setState('wander');
          this.pause = 2 + this.rand() * 3;
        }
        break;
      default: // wander
        if (this.chatTime > 0) {
          this.chatTime -= dt;
          facePlayer();
          if (this.chatTime <= 0) this.body.setTalking(false);
        } else if (this.pause > 0) {
          this.pause -= dt;
          if (this.pause <= 0) this.goSomewhere();
        } else if (this.route.length) {
          wantedSpeed = this.followRoute(this.walkSpeed);
          if (!this.route.length) {
            this.pause = 4 + this.rand() * 8;
            this.doing = `hanging around ${this.place.name}`;
          }
        } else {
          this.pause = 0.5;
        }
    }

    // Step aside if the player walks into us (unless we're lying on the ground).
    if (this.standing && this.state !== 'fight') {
      const ax = pos.x - player.position.x, az = pos.z - player.position.z;
      const gap = Math.hypot(ax, az);
      if (gap < 0.8 && gap > 1e-4) {
        pos.x += (ax / gap) * (0.8 - gap);
        pos.z += (az / gap) * (0.8 - gap);
      }
    }

    this.speed = THREE.MathUtils.lerp(this.speed, wantedSpeed, 1 - Math.exp(-6 * dt));
    if (this.standing) {
      const turn = this.targetHeading - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-8 * dt));
      pos.x += Math.sin(this.heading) * this.speed * dt;
      pos.z += Math.cos(this.heading) * this.speed * dt;
      this.town.collision.resolve(pos, RADIUS);
    }
    pos.y = THREE.MathUtils.lerp(pos.y, this.town.heightAt(pos.x, pos.z), 1 - Math.exp(-15 * dt));
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, this.standing ? this.speed : 0);
  }

  // Head for the next point on the route; returns the speed to move at.
  followRoute(speed) {
    const pos = this.position;
    const next = this.route[0];
    const dx = next.x - pos.x, dz = next.z - pos.z;
    if (Math.hypot(dx, dz) < 0.6) {
      this.route.shift();
      return this.route.length ? speed : 0;
    }
    this.targetHeading = Math.atan2(dx, dz);
    return speed;
  }

  chat() {
    this.chatTime = 5;
    this.body.setTalking(true);
  }

  // What they say when you press E. Scripted lines that depend on what's happened.
  greeting(stars) {
    if (this.timesHitByPlayer >= 2) return "You again? Get away from me or I'm calling someone.";
    if (this.timesHitByPlayer === 1) return 'You hit me earlier. Keep your distance.';
    if (this.state === 'watch') return "I saw what you did. Not cool.";
    if (stars >= 2) return "Uh, I don't want any trouble.";
    return `Hey there! Can't stop long, I'm ${this.doing}.`;
  }
}

export class Wanderers {
  constructor(town, outfits, castShadow, seed = 2026) {
    const rand = seededRandom(seed);
    this.people = outfits.map((outfit, i) => new Wanderer(i, outfit, town, rand, castShadow));
    this.events = [];
  }

  update(dt, player) {
    for (const person of this.people) person.update(dt, player, this.events);
    // Nudge apart anyone standing inside someone else. n^2, but n is small.
    const room = 0.75;
    for (let i = 0; i < this.people.length; i++) {
      if (!this.people[i].standing) continue;
      const a = this.people[i].position;
      for (let j = i + 1; j < this.people.length; j++) {
        if (!this.people[j].standing) continue;
        const b = this.people[j].position;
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

  // Take the events raised since last frame (who hurt the player, and so on).
  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  colliders() {
    return this.people.filter((p) => p.standing).map((p) => ({ x: p.position.x, z: p.position.z, r: RADIUS }));
  }

  // Nearest person within `within` metres who's on their feet and not running off.
  nearest(pos, within, filter = (p) => p.standing && p.state !== 'flee') {
    let best = null, bestDist = within;
    for (const p of this.people) {
      if (!filter(p)) continue;
      const d = p.position.distanceTo(pos);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    return best;
  }

  witness(where, stars, victim) {
    for (const p of this.people) if (p !== victim) p.witness(where, stars);
  }
}
