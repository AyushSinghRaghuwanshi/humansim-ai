import * as THREE from 'three';
import { Wanderer } from '../npc/wanderers.js';
import { POLICE_OUTFITS } from '../characters/people.js';
import { arrestFine, formatPrice } from '../economy/rules.js';
import { NPC_PUNCH_DAMAGE } from '../combat/rules.js';
import { canArrest } from './arrestRules.js';
import { WalkingDistances, beat, dispatch, patrolZones } from './dispatch.js';

// The town's police. Officers walk a beat. Hit one of them, or hit anyone while one of them
// is close enough to see it, and they come after you on foot. An officer has to win a
// punch exchange before they can cuff you and take you to the station.

const SIGHT = 32; // metres: officers notice trouble this close
const CHASE_SPEED = 4.9;
const FIGHT_RANGE = 1.25;
const REPLAN_EVERY = 1.2; // seconds between fresh routes while chasing
const JOIN_CHASE_WITHIN = 180; // metres: how far away officers are called in from
const LOSE_THEM_AFTER = 12; // seconds with no officer close by
const PHONED_IN_AT = 3; // stars: at this level a witness has already called it in
const ON_SCENE = 30; // seconds an officer stays at a welfare check or a gathering
const SURNAMES =['Alvarez', 'Brennan', 'Okoye', 'Hartley', 'Quinn', 'Moreno', 'Kaplan', 'Dubois', 'Reid', 'Santos'];

// What happens over an arrest, in seconds from the moment you're grabbed.
const CUFFED_AT = 0.4;
const FADE_AT = 2.6;
const MOVED_AT = 3.4;
const DONE_AT = 4.6;

class Officer extends Wanderer {
  constructor(id, outfit, town, rand, castShadow, police, badge) {
    super(id, outfit, town, rand, castShadow);
    this.police = police;
    this.name = `Officer ${SURNAMES[badge % SURNAMES.length]}`;
    this.cash = 0;
    this.bravery = 1;
    this.walkSpeed = 1.25 + rand() * 0.2;
    this.runSpeed = CHASE_SPEED;
    this.state = 'patrol';
    this.doing = 'on patrol';
    this.replan = 0;
    this.resetExchange();
  }

  resetExchange() {
    this.punchesLanded = 0;
    this.punchesTaken = 0;
    this.pendingHit = -1;
  }

  landPunch() {
    this.police.landPunch(this);
  }

  // Officers never wander off home or into shops; when they're done with something they
  // go back to their beat, or back to the chase.
  setState(state, duration = 0) {
    if (state === 'wander' || state === 'flee') state = this.police.wanted ? 'chase' : 'patrol';
    super.setState(state, duration);
    if (state === 'patrol') {
      this.doing = 'on patrol';
      this.task = null;
    }
    if (state === 'chase') {
      this.doing = 'after you';
      this.task = null;
    }
  }

  takeHit(damage, attacker, stars, options) {
    const result = super.takeHit(damage, attacker, stars, options);
    if (result === 'hit') {
      this.shout = this.pick(["Assaulting an officer? You're done!", "That's it, you're under arrest!", 'Hands where I can see them!']);
      this.setState('chase');
    }
    if (result === 'knockout') this.resetExchange();
    this.police.alert(this);
    return result;
  }

  // Someone got hit nearby. If we saw it, the chase is on.
  witness(where) {
    if (this.standing && this.position.distanceTo(where) < SIGHT) this.police.alert(this);
  }

  greeting() {
    if (this.police.wanted) return "Don't move!";
    return this.pick(['Evening. Keep out of trouble.', 'Move along, nothing to see.', 'Stay safe out there.']);
  }

  think(dt, player, events) {
    const pos = this.position;
    switch (this.state) {
      case 'patrol':
        if (this.pause > 0) {
          this.pause -= dt;
          return 0;
        }
        if (!this.route.length) {
          this.walkBeat();
          return 0;
        }
        if (this.followRoute(this.walkSpeed) === 0 || !this.route.length) this.pause = 3 + this.rand() * 5;
        return this.walkSpeed;
      case 'chase': {
        const inVehicle = this.police.driving.driving;
        if (inVehicle || player.arrested || player.down) this.pendingHit = -1;
        this.advancePunch(dt, player, events);
        if (player.arrested || player.down) return 0;
        const target = this.police.suspectPosition();
        const gap = Math.hypot(target.x - pos.x, target.z - pos.z);
        if (gap <= (inVehicle ? 2 : FIGHT_RANGE)) {
          this.targetHeading = Math.atan2(target.x - pos.x, target.z - pos.z);
          if (!inVehicle) this.startPunch();
          return 0;
        }
        if (this.body.busy) return 0;
        // Close: straight at you. Further off: along the pavement, so they don't get stuck
        // against the side of a building.
        this.replan -= dt;
        if (gap < 9) {
          this.route = [];
          this.targetHeading = Math.atan2(target.x - pos.x, target.z - pos.z);
          return CHASE_SPEED;
        }
        if (this.replan <= 0 || !this.route.length) {
          this.replan = REPLAN_EVERY;
          const { nav } = this.town;
          this.setRoute(nav.path(nav.nearest(pos.x, pos.z), nav.nearest(target.x, target.z)), 0);
          this.route.push(new THREE.Vector3(target.x, 0, target.z));
        }
        return this.followRoute(CHASE_SPEED);
      }
      case 'cuffing':
        this.targetHeading = Math.atan2(player.position.x - pos.x, player.position.z - pos.z);
        return 0;
      // Answering a town incident (police/dispatch.js decides who goes).
      case 'respond': {
        if (!this.route.length || this.followRoute(this.walkSpeed * 1.25) === 0 || !this.route.length) {
          if (Math.hypot(this.task.x - pos.x, this.task.z - pos.z) < 6) {
            this.state = 'attend';
            this.onScene = ON_SCENE;
            this.doing = this.task.kind === 'welfare check' ? 'checking on a resident' : 'keeping an eye on the gathering';
            this.police.arrived(this);
          } else if (!this.route.length) {
            this.police.sendTo(this, this.task);
          }
          return 0;
        }
        return this.walkSpeed * 1.25;
      }
      case 'attend':
        this.onScene -= dt;
        this.targetHeading = Math.atan2(this.task.x - pos.x, this.task.z - pos.z);
        if (this.onScene <= 0) this.setState('patrol');
        return 0;
      default:
        return super.think(dt, player, events);
    }
  }

  // Somewhere within a couple of blocks, or (coordinated dispatch) somewhere in this officer's zone.
  walkBeat() {
    const { nav } = this.town;
    const pos = this.position;
    if (this.police.strategy === 'coordinated') {
      const node = beat('coordinated', { node: nav.nearest(pos.x, pos.z), zone: this.zone }, nav, this.rand, this.police.zones);
      this.setRoute(nav.path(nav.nearest(pos.x, pos.z), node), this.lane);
      return;
    }
    for (let attempt = 0; attempt < 10; attempt++) {
      const node = nav.nodes[Math.floor(this.rand() * nav.nodes.length)];
      if (Math.hypot(node.x - pos.x, node.z - pos.z) < 140) {
        this.setRoute(nav.path(nav.nearest(pos.x, pos.z), node.id), this.lane);
        return;
      }
    }
    this.pause = 2;
  }
}

export class Police {
  constructor({ town, npcs, player, fights, hud, sounds, driving, wallet, count, castShadow, rand }) {
    Object.assign(this, { town, npcs, player, fights, hud, sounds, driving, wallet, rand });
    this.wanted = false;
    this.unseenFor = 0;
    this.arrest = null;
    this.officers = [];

    const station = town.layout.buildings.find((b) => b.kind === 'police');
    this.station = station
      ? { x: station.entrance.x, z: station.entrance.z, name: station.name }
      : { x: 0, z: 0, name: 'the police station' };

    // Town incidents (welfare checks, gatherings) come from the resident director's events.
    this.strategy = 'coordinated';
    this.incidents = () => [];
    this.zones = patrolZones(town.nav, count, rand);
    this.walking = new WalkingDistances(town.nav);
    this.assigned = new Map(); // incident id -> officers on it
    this.dispatchLeft = 0;
    this.stats = { dispatched: 0, arrived: 0, responseSeconds: 0 };
    for (let i = 0; i < count; i++) {
      const officer = new Officer(10000 + i, POLICE_OUTFITS[i % POLICE_OUTFITS.length], town, rand, castShadow, this, i);
      officer.zone = i;
      // The first two start outside the station; the rest are spread around town.
      if (i < 2) officer.position.set(this.station.x + (i ? 1.5 : -1.5), town.heightAt(this.station.x, this.station.z), this.station.z);
      this.officers.push(npcs.add(officer));
    }
  }

  get busy() {
    return Boolean(this.arrest);
  }

  // Where the officers are running to: you, or the car you're in.
  suspectPosition() {
    return this.driving.driving ? this.driving.car.position : this.player.position;
  }

  // An officer saw something (or got hit).
  alert(officer) {
    if (this.arrest) return;
    if (!this.wanted) {
      this.wanted = true;
      this.hud.showDialogue(officer.name, officer.shout ?? this.pick(['Police! Stop right there!', 'Freeze! Police!', 'You! Hands up!']), 'police');
      officer.shout = null;
      this.sounds.whistle?.();
    }
    this.unseenFor = 0;
    this.fights.heat = Math.max(this.fights.heat, 2);
    const near = this.suspectPosition();
    for (const cop of this.officers) {
      if (['patrol', 'watch', 'respond', 'attend'].includes(cop.state) && cop.position.distanceTo(near) < JOIN_CHASE_WITHIN) {
        cop.pinned = true;
        cop.setState('chase');
      }
    }
  }

  pick(lines) {
    return lines[Math.floor(this.rand() * lines.length)];
  }

  landPunch(officer) {
    officer.punchesLanded++;
    const eligible = canArrest(officer.punchesLanded, officer.punchesTaken);
    // Preserve a last point of health if this blow leads into the arrest sequence.
    this.player.hurt(eligible ? Math.min(NPC_PUNCH_DAMAGE, this.player.health - 1) : NPC_PUNCH_DAMAGE);
    if (eligible) this.grab(officer);
  }

  // Called after a landed punch. Reaching the player alone cannot trigger an arrest.
  grab(officer) {
    if (!this.wanted || this.arrest || this.player.down || this.player.arrested || this.driving.driving ||
        officer.state !== 'chase' || !canArrest(officer.punchesLanded, officer.punchesTaken)) return;
    this.arrest = { officer, t: 0, fine: arrestFine(this.wallet.cash, this.fights.stars), moved: false };
    officer.setState('cuffing');
    officer.body.play('cuffing', { hold: true });
    this.player.arrested = true;
    this.player.velocity.set(0, 0, 0);
    this.hud.showDialogue(officer.name, this.pick(["You're under arrest. Hands behind your back.", "Don't resist. You're coming with me.", 'Gotcha. You have the right to remain silent.']), 'police');
    this.hud.showBusted(true);
  }

  update(dt) {
    if (this.arrest) {
      this.updateArrest(dt);
      return;
    }
    // Enough witnesses and somebody has called it in, whether an officer saw it or not.
    if (!this.wanted && this.fights.stars >= PHONED_IN_AT) {
      const nearest = this.officers.filter((o) => o.standing).sort((a, b) =>
        a.position.distanceTo(this.player.position) - b.position.distanceTo(this.player.position))[0];
      if (nearest) {
        nearest.shout = 'Dispatch, I see the suspect. Moving in.';
        this.alert(nearest);
      }
    }
    if (!this.wanted) {
      this.dispatchLeft -= dt;
      if (this.dispatchLeft <= 0) {
        this.dispatchLeft = 1;
        this.dispatchIncidents();
      }
      return;
    }

    // Still being chased while any officer on the case is close.
    const where = this.suspectPosition();
    const close = this.officers.some((o) => o.state === 'chase' && o.position.distanceTo(where) < 45);
    this.unseenFor = close ? 0 : this.unseenFor + dt;
    if (close) this.fights.quietFor = 0; // your stars don't fade with the police on your tail
    if (this.unseenFor > LOSE_THEM_AFTER) {
      this.wanted = false;
      this.standDown();
      this.fights.heat = Math.min(this.fights.heat, 1.9);
      this.hud.showNotice('You lost the police');
    }
  }

  standDown() {
    for (const cop of this.officers) {
      cop.pinned = false;
      cop.resetExchange();
      if (cop.state === 'chase' || cop.state === 'cuffing') cop.setState('patrol');
    }
  }

  // Match free officers to open town incidents (police/dispatch.js), once a second.
  dispatchIncidents() {
    const { nav } = this.town;
    const open = this.incidents();
    const live = new Set(open.map((incident) => incident.id));
    for (const cop of this.officers) {
      if ((cop.state === 'respond' || cop.state === 'attend') && !live.has(cop.task?.id)) cop.setState('patrol');
    }
    for (const id of this.assigned.keys()) if (!live.has(id)) this.assigned.delete(id);
    const waiting = open.filter((incident) => !this.assigned.has(incident.id))
      .map((incident) => ({ ...incident, node: nav.nearest(incident.x, incident.z) }));
    if (!waiting.length) return;
    const officers = this.officers.map((cop, i) => ({ id: i, zone: cop.zone, node: nav.nearest(cop.position.x, cop.position.z),
      idle: cop.state === 'patrol' && cop.standing && !cop.pinned }));
    for (const [i, incidentId] of dispatch(this.strategy, officers, waiting, nav, this.walking)) {
      const cop = this.officers[i];
      const incident = waiting.find((x) => x.id === incidentId);
      cop.task = { ...incident, sentAt: performance.now() };
      this.assigned.set(incidentId, [...(this.assigned.get(incidentId) ?? []), cop]);
      this.stats.dispatched++;
      cop.setState('respond');
      cop.doing = incident.kind === 'welfare check' ? 'answering a welfare check' : 'heading to a gathering';
      this.sendTo(cop, incident);
    }
  }

  sendTo(cop, incident) {
    const { nav } = this.town;
    cop.setRoute(nav.path(nav.nearest(cop.position.x, cop.position.z), nav.nearest(incident.x, incident.z)), cop.lane);
    cop.route.push(new THREE.Vector3(incident.x, 0, incident.z));
  }

  arrived(cop) {
    const seconds = (performance.now() - cop.task.sentAt) / 1000;
    this.stats.arrived++;
    this.stats.responseSeconds += seconds;
    const entry = cop.task.entry;
    if (entry && !entry.police) entry.police = `${cop.name} arrived (${this.strategy} dispatch, ${Math.round(seconds)} s walk)`;
  }

  updateArrest(dt) {
    const a = this.arrest;
    const { player, officer } = { player: this.player, officer: a.officer };
    a.t += dt;
    if (a.t >= CUFFED_AT && !a.cuffed) {
      a.cuffed = true;
      player.body.play('cuffed', { hold: true });
      this.sounds.cuffs?.();
    }
    // The officer holds you from behind.
    const behind = new THREE.Vector3(-Math.sin(player.heading) * 0.65, 0, -Math.cos(player.heading) * 0.65);
    officer.position.set(player.position.x + behind.x, officer.position.y, player.position.z + behind.z);
    officer.heading = officer.targetHeading = player.heading;

    if (a.t >= FADE_AT && !a.faded) {
      a.faded = true;
      this.hud.fade(true);
    }
    if (a.t >= MOVED_AT && !a.moved) {
      // Off to the station: you come round on its front steps, fined and free to go.
      a.moved = true;
      const { x, z } = this.station;
      player.position.set(x, this.town.heightAt(x, z), z);
      player.heading = 0;
      officer.position.set(x + 1.2, player.position.y, z + 0.6);
      this.wallet.spend(a.fine);
      this.fights.heat = 0;
      this.wanted = false;
      this.standDown();
      this.hud.showBusted(false);
    }
    if (a.t >= DONE_AT) {
      player.body.reset();
      player.arrested = false;
      officer.body.reset();
      officer.setState('patrol');
      this.hud.fade(false);
      this.hud.showNotice(`Busted. Fined ${formatPrice(a.fine)} at ${this.station.name}`);
      this.arrest = null;
    }
  }
}
