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
const INDOOR_KINDS = new Set(['home', 'work', 'shop', 'food', 'community']);
const isNight = (hours) => hours >= 22 || hours < 6;
const NPC_PUNCH_SPEED = 1.5;
const NPC_PUNCH_COOLDOWN = 1.3;

// Outfits for `count` people, never the player's own look.
export function outfitsFor(count, seed, exclude = null) {
  const rand = seededRandom(seed);
  const pool = OUTFITS.filter((o) => o !== exclude);
  return Array.from({ length: count }, () => pool[Math.floor(rand() * pool.length)]);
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
    this.state = 'wander'; // wander · flee · watch · fight · down · rising · cheer · inside · bench · sit
    this.partner = null; // who we're chatting with
    this.bench = null;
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

  // On their feet and out in the street (not lying down, sitting, or indoors).
  get standing() {
    return this.state !== 'down' && this.state !== 'rising' && this.state !== 'inside' && this.state !== 'sit';
  }

  get visible() {
    return this.state !== 'inside';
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
    // Late at night most people head home.
    const homes = layout.destinations.filter((d) => d.kind === 'home');
    const pool = isNight(this.town.hours()) && this.rand() < 0.75 ? homes : layout.destinations;
    const place = pool[Math.floor(this.rand() * pool.length)];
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

  pick(lines) {
    return lines[Math.floor(this.rand() * lines.length)];
  }

  setState(state, duration = 0) {
    if (state !== 'wander') this.endChat();
    if (this.state === 'sit' && state !== 'sit') {
      this.body.reset();
      if (this.bench?.taken === this) this.bench.taken = null;
      this.bench = null;
    }
    this.state = state;
    this.stateTime = duration;
    this.chatTime = 0;
    this.body.setTalking(false);
  }

  // The player punched us. Returns 'hit' or 'knockout'.
  takeHit(damage, attacker, stars) {
    if (this.state === 'sit') this.setState('wander');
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
      this.setState('fight', 12);
      this.doing = 'squaring up to you';
      this.shout = this.pick(['Hey! What was that for?', "You want a fight? You've got one!", 'Big mistake, pal.']);
    } else {
      this.runFrom(attacker);
      this.shout = this.pick(['Help! Somebody help!', 'Leave me alone!', "Ow! What's wrong with you?"]);
    }
    return 'hit';
  }

  // Someone nearby saw the player hit somebody.
  witness(where, stars) {
    if (!this.standing || this.state === 'fight' || this.state === 'flee') return;
    const distance = this.position.distanceTo(where);
    const reaction = reactionTo({ bravery: this.bravery, distance, stars, victim: false });
    if (reaction === 'flee') this.runFrom(where);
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
      case 'inside':
        if (this.stateTime <= 0) {
          this.object3d.visible = true;
          this.setState('wander');
          this.pause = 0.5 + this.rand();
          this.doing = `just left ${this.place.name}`;
        }
        break;
      case 'bench':
        if (this.route.length && this.stateTime > 0) {
          wantedSpeed = this.followRoute(this.walkSpeed);
        } else if (this.bench && this.position.distanceTo(new THREE.Vector3(this.bench.seatX, pos.y, this.bench.seatZ)) < 1.2) {
          pos.x = this.bench.seatX;
          pos.z = this.bench.seatZ;
          this.heading = this.targetHeading = this.bench.rotation;
          this.speed = 0;
          this.body.play('sit', { hold: true });
          this.setState('sit', 20 + this.rand() * 30);
          this.doing = 'sitting on a bench in the park';
        } else {
          this.leaveBench();
        }
        break;
      case 'sit':
        if (this.stateTime <= 0) {
          this.body.play('stand');
          this.leaveBench();
          this.pause = this.body.moveLength('stand');
        }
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
        } else if (this.stateTime <= 0 || toPlayer > 12) {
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
        if (this.partner && this.pause > 0) {
          this.targetHeading = Math.atan2(this.partner.position.x - pos.x, this.partner.position.z - pos.z);
          this.pause -= dt;
          if (this.pause <= 0 || this.partner.state !== 'wander') this.endChat();
        } else if (this.chatTime > 0) {
          this.chatTime -= dt;
          facePlayer();
          if (this.chatTime <= 0) this.body.setTalking(false);
        } else if (this.pause > 0) {
          this.pause -= dt;
          if (this.pause <= 0) this.goSomewhere();
        } else if (this.route.length) {
          wantedSpeed = this.followRoute(this.walkSpeed);
          if (!this.route.length) this.arrive();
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
      const nearSeat = this.state === 'bench' && this.route.length === 1
        && Math.hypot(this.route[0].x - pos.x, this.route[0].z - pos.z) < 2.5;
      if (!nearSeat) this.town.collision.resolve(pos, RADIUS);
    }
    pos.y = THREE.MathUtils.lerp(pos.y, this.town.heightAt(pos.x, pos.z), 1 - Math.exp(-15 * dt));
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, this.standing ? this.speed : 0);
  }

  // Got to where we were going: go in, find a bench, or just hang about.
  arrive() {
    const place = this.place;
    const night = isNight(this.town.hours());
    if (place.kind === 'park' || place.kind === 'rest') {
      const bench = this.town.freeBench(this.position, 35);
      if (bench) {
        bench.taken = this;
        this.bench = bench;
        this.route = [new THREE.Vector3(bench.seatX, 0, bench.seatZ)];
        this.setState('bench', 25);
        this.doing = 'looking for somewhere to sit';
        return;
      }
    }
    const goIn = place.building && INDOOR_KINDS.has(place.kind) && this.rand() < (night && place.kind === 'home' ? 0.95 : 0.55);
    if (goIn) {
      // Night at home lasts a good while; a shop visit is quick.
      const stay = night && place.kind === 'home' ? 60 + this.rand() * 90 : 12 + this.rand() * 25;
      this.setState('inside', stay);
      this.object3d.visible = false;
      this.doing = place.kind === 'home' ? `at home in ${place.name}` : `inside ${place.name}`;
      return;
    }
    this.pause = 4 + this.rand() * 8;
    this.doing = `hanging around ${place.name}`;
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

  leaveBench() {
    if (this.bench?.taken === this) this.bench.taken = null;
    this.bench = null;
    this.state = 'wander';
    this.route = [];
  }

  startChat(other) {
    this.partner = other;
    other.partner = this;
    const time = 6 + this.rand() * 6;
    this.pause = other.pause = time;
    this.doing = `chatting with ${other.name.split(' ')[0]}`;
    other.doing = `chatting with ${this.name.split(' ')[0]}`;
  }

  endChat() {
    const other = this.partner;
    this.partner = null;
    if (other?.partner === this) other.partner = null;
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
    this.town = town;
    this.rand = rand;
    this.outfits = outfits;
    this.castShadow = castShadow;
    this.people = outfits.map((outfit, i) => new Wanderer(i, outfit, town, rand, castShadow));
    this.events = [];
  }

  // Add someone at a spot (a driver you've just thrown out of their car, say). Uses an outfit
  // that's already loaded. Keeps the crowd from growing without limit.
  spawn(at) {
    if (!this.outfits.length || this.people.length >= this.outfits.length + 8) return null;
    const outfit = this.outfits[Math.floor(this.rand() * this.outfits.length)];
    const person = new Wanderer(this.people.length, outfit, this.town, this.rand, this.castShadow);
    person.position.set(at.x, this.town.heightAt(at.x, at.z), at.z);
    person.pause = 3;
    this.people.push(person);
    return person;
  }

  update(dt, player) {
    for (const person of this.people) person.update(dt, player, this.events);
    this.pairUp(dt);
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

  // People idling near each other sometimes strike up a conversation.
  pairUp(dt) {
    this.pairTimer = (this.pairTimer ?? 0) - dt;
    if (this.pairTimer > 0) return;
    this.pairTimer = 0.5;
    const idle = this.people.filter((p) => p.state === 'wander' && !p.partner && !p.route.length && p.pause > 1.5 && p.chatTime <= 0);
    for (let i = 0; i < idle.length; i++) {
      const a = idle[i];
      if (a.partner) continue;
      for (let j = i + 1; j < idle.length; j++) {
        const b = idle[j];
        if (!b.partner && a.position.distanceTo(b.position) < 4 && a.rand() < 0.5) { a.startChat(b); break; }
      }
    }
  }

  // Everyone visible on foot, for drivers to watch out for.
  walkers() {
    return this.people.filter((p) => p.visible).map((p) => ({ x: p.position.x, z: p.position.z }));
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
