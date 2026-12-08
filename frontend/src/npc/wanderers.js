import * as THREE from 'three';
import { Person, OUTFITS } from '../characters/people.js';
import { bodyLanguage, chooseStagger, movementProfile } from '../characters/motion.js';
import { seededRandom } from '../world/textures.js';
import {
  NPC_MAX_HEALTH, NPC_PUNCH_DAMAGE, KO_SECONDS, inPunchRange, reactionTo,
} from '../combat/rules.js';

// The original scripted controller. Unmanaged characters pick a random place,
// walk there along the pavement, hang around and go somewhere else. Hit one and they react:
// run, stand and stare, or fight back, depending on how brave they are and how much trouble
// you're already in. All of this is hand-written rules; the dialogue panel says so.

// Names live with the planner, which writes them into LLM prompts.
export { nameFor } from './plans.js';
import { nameFor } from './plans.js';

const RADIUS = 0.3;
const INDOOR_KINDS = new Set(['home', 'work', 'shop', 'food', 'community']);
const isNight = (hours) => hours >= 22 || hours < 6;
const NPC_PUNCH_SPEED = 1.5;
const NPC_PUNCH_COOLDOWN = 1.3;

// Keeping a big crowd cheap: people further than this from you are moved to somewhere just
// out of sight nearer you, so the streets you're on stay busy without simulating the whole
// town in detail.
const RECYCLE_BEYOND = 85;
const RESPAWN_RING = [25, 75];

// Outfits for `count` people, never the player's own look.
export function outfitsFor(count, seed, exclude = null) {
  const rand = seededRandom(seed);
  const pool = OUTFITS.filter((o) => o !== exclude);
  return Array.from({ length: count }, () => pool[Math.floor(rand() * pool.length)]);
}

// Most people carry a bit of cash; office workers carry more.
function pocketMoney(outfit, rand) {
  if (rand() < 0.3) return 0;
  const base = outfit.startsWith('Business') ? 60 : 10;
  return Math.round(base + rand() * base * 2.5);
}

export class Wanderer {
  constructor(id, outfit, town, rand, castShadow) {
    this.id = id;
    this.name = nameFor(id);
    this.outfit = outfit;
    this.cash = pocketMoney(outfit, rand);
    this.pinned = false; // true while a mission or the police need this person to stay put
    this.town = town;
    this.rand = rand;
    this.profile = movementProfile(seededRandom(id * 7919 + 17));
    this.body = new Person(outfit, rand, { castShadow, height: 0.94 + rand() * 0.12, profile: this.profile });
    this.object3d = this.body.object3d;
    town.scene.add(this.object3d);

    this.walkSpeed = (1.1 + rand() * 0.4) * this.profile.walkScale;
    this.runSpeed = (3.8 + rand() * 0.8) * this.profile.runScale;
    this.bravery = rand();
    this.lane = (rand() - 0.5) * 1.2; // keeps people from all walking on one line
    this.heading = 0;
    this.targetHeading = 0;
    this.speed = 0;
    this.route = [];
    this.pause = rand() * 3;
    this.chatTime = 0;
    this.playerConversation = false;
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
    if (!this.visible) return false;
    return this.state !== 'down' && this.state !== 'rising' && this.state !== 'inside' && this.state !== 'sit';
  }

  get visible() {
    return this.state !== 'inside' && !(this.state === 'wander' && this.residentEnabled && this.resident.indoors);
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
    // Most trips are local: of a few random places, go to the nearest.
    let place = null, best = Infinity;
    for (let i = 0; i < 5; i++) {
      const option = pool[Math.floor(this.rand() * pool.length)];
      const node = nav.nodes[option.node];
      const d = Math.hypot(node.x - pos.x, node.z - pos.z);
      if (d < best) { best = d; place = option; }
    }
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

  // The player punched us, or hit us with a car (`vehicle` is its speed in m/s). Returns 'hit',
  // 'knockout', or 'floored' (a car knocked them over but they are still conscious).
  takeHit(damage, attacker, stars, { vehicle = 0 } = {}) {
    if (this.state === 'sit') this.setState('wander');
    if (!this.standing) return null;
    this.health = Math.max(0, this.health - damage);
    this.timesHitByPlayer++;
    // A shove away from the punch, and they turn to face whoever hit them. A car throws them
    // instead (driving.js), and they go down facing whichever way they were.
    const dx = this.position.x - attacker.x, dz = this.position.z - attacker.z;
    const d = Math.hypot(dx, dz) || 1;
    if (!vehicle) {
      this.position.x += (dx / d) * 0.35;
      this.position.z += (dz / d) * 0.35;
      this.heading = this.targetHeading = Math.atan2(-dx, -dz);
    }
    this.pendingHit = -1;
    this.town.residentDirector?.harm(this, attacker);

    // A car at more than a fast walk takes anyone off their feet, conscious or not.
    if (this.health > 0 && vehicle >= 4) {
      this.setState('down', 2.5 + this.rand() * 2);
      this.route = [];
      this.body.knockDown({ x: dx / d, z: dz / d }, this.speed, { vehicle });
      this.speed = 0;
      this.doing = 'knocked down by a car';
      return 'floored';
    }
    if (this.health === 0) {
      this.setState('down', KO_SECONDS);
      this.route = [];
      this.body.knockDown({ x: dx / d, z: dz / d }, this.speed, { vehicle });
      this.speed = 0;
      this.doing = 'out cold on the pavement';
      if (this.cash > 0) {
        // Whatever was in their pockets ends up on the pavement.
        this.town.dropCash?.(this.position, this.cash);
        this.cash = 0;
      }
      return 'knockout';
    }
    const stagger = chooseStagger({ x: dx / d, z: dz / d }, this.heading, damage / 40, this.profile, this.rand);
    if (stagger) this.body.stagger(stagger);
    else this.body.play('flinch', { speed: 1.5 });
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
    this.move(dt, player, this.think(dt, player, events));
  }

  startPunch() {
    if (this.punchCooldown > 0 || this.body.busy) return;
    this.heading = this.targetHeading;
    this.body.play('punch', { speed: NPC_PUNCH_SPEED });
    this.punchCooldown = NPC_PUNCH_COOLDOWN + this.rand() * 0.5;
    this.pendingHit = this.body.moveLength('punch', NPC_PUNCH_SPEED) * 0.45;
  }

  advancePunch(dt, player, events) {
    this.punchCooldown = Math.max(0, this.punchCooldown - dt);
    if (this.pendingHit < 0) return;
    this.pendingHit -= dt;
    if (this.pendingHit < 0 && this.standing && !player.down && !player.arrested &&
        inPunchRange(this.position, this.heading, player.position, 1.4)) {
      this.landPunch(player);
      events.push({ type: 'player-hurt', by: this });
    }
  }

  landPunch(player) {
    player.hurt(NPC_PUNCH_DAMAGE);
  }

  // Decide what to do this frame; returns how fast we want to be moving.
  think(dt, player, events) {
    const pos = this.position;
    let wantedSpeed = 0;
    this.stateTime -= dt;
    this.advancePunch(dt, player, events);
    const toPlayer = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
    const facePlayer = () => { this.targetHeading = Math.atan2(player.position.x - pos.x, player.position.z - pos.z); };
    if (this.playerConversation && toPlayer < 4 && (this.state === 'wander' || this.state === 'companion')) {
      facePlayer();
      return 0;
    }

    switch (this.state) {
      case 'down':
        if (this.stateTime <= 0) {
          this.body.getUp();
          this.health = Math.max(this.health, 40);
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
      case 'companion': {
        // Walking with the player because they agreed to: keep a spot beside them, catch up if
        // they get ahead, wait when they stop. They go their own way after a while, if the player
        // goes too far ahead, or if the player is knocked down.
        if (this.stateTime <= 0 || this.keepWalking?.() === false || toPlayer > 30 || player.down || player.arrested) {
          this.stopWalkingWith('went on their way');
          break;
        }
        const h = player.heading ?? 0;
        const side = Math.sign((pos.x - player.position.x) * Math.cos(h) - (pos.z - player.position.z) * Math.sin(h)) || 1;
        const tx = player.position.x + Math.cos(h) * side * 1.1 - Math.sin(h) * 0.2;
        const tz = player.position.z - Math.sin(h) * side * 1.1 - Math.cos(h) * 0.2;
        const gap = Math.hypot(tx - pos.x, tz - pos.z);
        const playerSpeed = Math.hypot(player.velocity?.x ?? 0, player.velocity?.z ?? 0);
        // Someone walking with you keeps up even when you run: they can go a little faster than you.
        const top = Math.max(this.runSpeed, Math.min(playerSpeed + 1, 7));
        if (gap > 0.45) {
          this.targetHeading = Math.atan2(tx - pos.x, tz - pos.z);
          wantedSpeed = gap > 6 ? top : Math.min(top, Math.max(this.walkSpeed * 0.6, playerSpeed + gap * 0.8));
        } else if (playerSpeed > 0.3) {
          this.targetHeading = h;
          wantedSpeed = playerSpeed;
        } else {
          facePlayer();
        }
        if (this.chatTime > 0) {
          this.chatTime -= dt;
          if (this.chatTime <= 0) this.body.setTalking(false);
        }
        break;
      }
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
        } else if (!player.arrested) {
          this.startPunch();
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
        if (this.residentEnabled && !this.pinned) {
          if (this.chatTime > 0) {
            this.chatTime -= dt;
            facePlayer();
            if (this.chatTime <= 0) this.body.setTalking(false);
          } else if (this.route.length) {
            wantedSpeed = this.followRoute(this.walkSpeed);
          }
          break;
        }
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
    return wantedSpeed;
  }

  // Struck by a car: carried along the car's path and up off the ground, then down, sliding to a
  // stop. velocity is in m/s {x, z}; up is the upward speed. The fall itself plays as usual.
  throwBy(velocity, up = 0) {
    this.flight = { vx: velocity.x, vz: velocity.z, vy: up, y: 0 };
    this.speed = 0;
  }

  // Integrates a throw: gravity while airborne, then the body slides and scrapes to a halt.
  fly(dt) {
    const f = this.flight;
    const pos = this.position;
    if (f.y > 0 || f.vy > 0) {
      f.vy -= 9.8 * dt;
      f.y = Math.max(0, f.y + f.vy * dt);
      if (f.y === 0) {
        // A hard landing bounces a little; the landing takes a good part of the speed.
        f.vy = f.vy < -3 ? -f.vy * 0.25 : 0;
        f.vx *= 0.65;
        f.vz *= 0.65;
      }
    } else {
      const slow = Math.exp(-5 * dt);
      f.vx *= slow;
      f.vz *= slow;
    }
    pos.x += f.vx * dt;
    pos.z += f.vz * dt;
    this.town.collision.resolve(pos, RADIUS);
    pos.y = this.town.heightAt(pos.x, pos.z) + f.y;
    if (f.y === 0 && Math.hypot(f.vx, f.vz) < 0.15) this.flight = null;
  }

  // Turn, step and animate.
  move(dt, player, wantedSpeed) {
    const pos = this.position;
    if (this.flight) {
      this.fly(dt);
      this.object3d.rotation.y = this.heading;
      this.body.update(dt, 0, 1);
      return;
    }
    // Step aside if the player walks into us (unless we're lying down or after them).
    if (!player.absent && this.standing && this.state !== 'fight' && this.state !== 'chase' && this.state !== 'cuffing') {
      const ax = pos.x - player.position.x, az = pos.z - player.position.z;
      const gap = Math.hypot(ax, az);
      if (gap < 0.8 && gap > 1e-4) {
        pos.x += (ax / gap) * (0.8 - gap);
        pos.z += (az / gap) * (0.8 - gap);
      }
    }

    // Body language from the resident model when there is one: tired people walk slower and
    // stoop, and people look at whoever they're talking to or wary of.
    const r = this.residentEnabled ? this.resident : null;
    this.body.mood = r ? { fatigue: r.fatigue, sadness: r.sadness, fear: r.fear, confidence: r.confidence, happiness: r.happiness } : null;
    if (r && this.state === 'wander') wantedSpeed *= bodyLanguage(this.profile, this.body.mood).speedScale;
    const toPlayer = Math.hypot(player.position.x - pos.x, player.position.z - pos.z);
    this.body.lookTarget = this.partner?.position
      ?? ((this.state === 'watch' || this.state === 'flee' || (toPlayer < 5 && this.timesHitByPlayer)) ? player.position
        : toPlayer < 2.5 ? player.position : null);
    this.speed = THREE.MathUtils.lerp(this.speed, wantedSpeed, 1 - Math.exp(-this.profile.acceleration * dt));
    if (this.standing) {
      const turn = this.targetHeading - this.heading;
      this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-this.profile.turnRate * dt));
      pos.x += Math.sin(this.heading) * this.speed * dt;
      pos.z += Math.cos(this.heading) * this.speed * dt;
      const nearSeat = this.state === 'bench' && this.route.length === 1
        && Math.hypot(this.route[0].x - pos.x, this.route[0].z - pos.z) < 2.5;
      if (!nearSeat) this.town.collision.resolve(pos, RADIUS);
    }
    pos.y = THREE.MathUtils.lerp(pos.y, this.town.heightAt(pos.x, pos.z), 1 - Math.exp(-15 * dt));
    this.object3d.rotation.y = this.heading;
    this.body.update(dt, this.standing ? this.speed : 0, this.animateEvery ?? 1);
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
    const goIn = place.building && INDOOR_KINDS.has(place.kind) && this.rand() < (night && place.kind === 'home' ? 0.95 : 0.35);
    if (goIn) {
      // Night at home lasts a good while; a shop visit is quick.
      const stay = night && place.kind === 'home' ? 60 + this.rand() * 90 : 8 + this.rand() * 14;
      this.setState('inside', stay);
      this.object3d.visible = false;
      this.doing = place.kind === 'home' ? `at home in ${place.name}` : `inside ${place.name}`;
      return;
    }
    this.pause = 4 + this.rand() * 8;
    this.doing = `hanging around ${place.name}`;
  }

  // Head for the next point on the route; returns the speed to move at. At a signalled
  // crossing people wait at the kerb for the walk phase, unless they're running for their life.
  followRoute(speed) {
    const pos = this.position;
    const next = this.route[0];
    const dx = next.x - pos.x, dz = next.z - pos.z;
    if (Math.hypot(dx, dz) < 0.6) {
      this.route.shift();
      return this.route.length ? speed : 0;
    }
    this.targetHeading = Math.atan2(dx, dz);
    const signals = this.town.signals;
    this.waitingToCross = this.state !== 'flee' && signals ? !signals.mayCross(pos.x, pos.z, next.x, next.z) : false;
    if (this.waitingToCross) {
      this.doing = 'waiting for the lights';
      return 0;
    }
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

  // Stop and face the player for a while: listening to them, thinking, or answering.
  // Talking is true only while their own line is being said.
  holdConversation(seconds, talking = false) {
    if (this.state === 'companion') {
      this.chatTime = Math.max(this.chatTime, talking ? seconds : 0);
      this.body.setTalking(talking);
      return;
    }
    if (this.state !== 'wander') return;
    this.endChat();
    this.chatTime = Math.max(this.chatTime, seconds);
    this.speed = 0;
    this.body.setTalking(talking);
  }

  releasePlayerConversation() {
    this.playerConversation = false;
    this.body.setTalking(false);
  }

  // Agreed to walk along with the player (see playerChat.js actions).
  walkWith(seconds = 240) {
    if (this.state !== 'wander' && this.state !== 'companion') return false;
    this.endChat();
    this.route = [];
    this.pause = 0;
    this.setState('companion', seconds);
    this.doing = 'walking with you';
    return true;
  }

  stopWalkingWith(doing = 'went on their way') {
    if (this.state !== 'companion') return;
    this.onStopWalking?.(doing);
    this.onStopWalking = null;
    this.keepWalking = null;
    this.chatTime = 0;
    this.body.setTalking(false);
    this.setState('wander');
    this.pause = 1;
    this.doing = doing;
    // Head on to wherever they are going from here, not from where the walk began.
    this.route = [];
    this.residentGoal = null;
  }

  // Ends the conversation and gets on with their day.
  walkAway() {
    if (this.state === 'companion') this.stopWalkingWith('walked off');
    this.chatTime = 0;
    this.body.setTalking(false);
  }

  // What they say when you press E. Scripted lines that depend on what's happened.
  greeting(stars) {
    if (this.residentEnabled && (this.resident.relationships.player?.conflict ?? 0) > 0.28) {
      return 'I remember what happened. Keep your distance.';
    }
    if (this.residentEnabled && (this.resident.relationships.player?.friendship ?? 0) > 0.08 && stars < 2) {
      return `Good to see you again. I'm ${this.doing}.`;
    }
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
    this.nextId = this.people.length;
    this.events = [];
    this.frustum = new THREE.Frustum();
    this.viewMatrix = new THREE.Matrix4();
    this.sphere = new THREE.Sphere(new THREE.Vector3(), 1.3);
    this.recycleTimer = 0;
  }

  // Someone who isn't one of the ordinary townsfolk (a police officer, say).
  add(person) {
    this.people.push(person);
    return person;
  }

  createTrafficDriver() {
    const outfits = this.outfits.length ? this.outfits : OUTFITS;
    const outfit = outfits[Math.floor(this.rand() * outfits.length)];
    const driver = new Wanderer(this.nextId++, outfit, this.town, this.rand, false);
    driver.body.play('sit');
    driver.object3d.visible = false;
    return driver;
  }

  releaseTrafficDriver(driver) {
    driver.leftCarFor = 0;
    return this.add(driver);
  }

  // Add someone at a spot (a driver you've just thrown out of their car, say). Uses an outfit
  // that's already loaded. Keeps the crowd from growing without limit.
  spawn(at) {
    if (!this.outfits.length || this.people.length >= this.outfits.length + 8) return null;
    const outfit = this.outfits[Math.floor(this.rand() * this.outfits.length)];
    const person = new Wanderer(this.nextId++, outfit, this.town, this.rand, this.castShadow);
    person.position.set(at.x, this.town.heightAt(at.x, at.z), at.z);
    person.pause = 3;
    this.people.push(person);
    return person;
  }

  // `camera`: used to skip drawing and animating people who are off screen; `farthest`:
  // how far you can see before the fog hides everything.
  update(dt, player, camera, farthest, observer = player.position) {
    if (camera) {
      this.viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.viewMatrix);
    }
    for (const person of this.people) {
      const distance = person.position.distanceTo(observer);
      this.sphere.center.set(person.position.x, person.position.y + 0.9, person.position.z);
      const onScreen = camera !== false && (!camera || (distance < farthest && this.frustum.intersectsSphere(this.sphere)));
      person.object3d.visible = person.visible && onScreen;
      // Close up: every frame. Across the street: every other frame. Off screen: rarely.
      person.animateEvery = !onScreen ? 12 : distance < 25 ? 1 : distance < 60 ? 2 : 4;
      person.update(dt, player, this.events);
      if (person.leftCarFor != null) person.leftCarFor += dt;
    }
    for (let i = this.people.length - 1; i >= 0; i--) {
      const person = this.people[i];
      if (person.leftCarFor > 45 && person.state === 'wander' && person.position.distanceTo(observer) > 75 && !person.object3d.visible) {
        person.endChat();
        this.town.scene.remove(person.object3d);
        this.people.splice(i, 1);
      }
    }
    this.recycleTimer -= dt;
    if (this.recycleTimer <= 0) {
      this.recycleTimer = 1;
      if (camera !== false) this.recycle(player.position, camera);
    }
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

  // Bring anyone wandering far away back into the streets near you, somewhere you aren't
  // looking, so nobody pops into view.
  recycle(near, camera) {
    const { nav } = this.town;
    for (const person of this.people) {
      if (person.residentEnabled || person.pinned || person.position.distanceTo(near) < RECYCLE_BEYOND) continue;
      if (person.state !== 'wander' && person.state !== 'inside' && person.state !== 'patrol') continue;
      for (let attempt = 0; attempt < 12; attempt++) {
        const node = nav.nodes[Math.floor(this.rand() * nav.nodes.length)];
        const d = Math.hypot(node.x - near.x, node.z - near.z);
        if (d < RESPAWN_RING[0] || d > RESPAWN_RING[1]) continue;
        if (camera && attempt < 10) {
          // Prefer somewhere behind the camera.
          const toNode = new THREE.Vector3(node.x, 1, node.z).sub(camera.position).normalize();
          if (toNode.dot(camera.getWorldDirection(new THREE.Vector3())) > 0.3) continue;
        }
        person.setState(person.state === 'patrol' ? 'patrol' : 'wander');
        person.position.set(node.x, this.town.heightAt(node.x, node.z), node.z);
        person.route = [];
        person.pause = this.rand() * 2;
        person.object3d.visible = true;
        break;
      }
    }
  }

  // People idling near each other sometimes strike up a conversation.
  pairUp(dt) {
    this.pairTimer = (this.pairTimer ?? 0) - dt;
    if (this.pairTimer > 0) return;
    this.pairTimer = 0.5;
    const idle = this.people.filter((p) => !p.residentEnabled && p.state === 'wander' && !p.partner && !p.route.length && p.pause > 1.5 && p.chatTime <= 0);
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
