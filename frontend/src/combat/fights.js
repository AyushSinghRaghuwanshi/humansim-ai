import {
  PUNCH_DAMAGE, HEAT_PER_HIT, HEAT_PER_KNOCKOUT, starsFor, coolHeat, inPunchRange,
} from './rules.js';

// Ties the player's punches to the townsfolk: who gets hit, how much trouble that gets you
// into, who saw it, and what happens when you get knocked out yourself.

const AUTO_AIM = 1.8; // metres: swing at the nearest person this close in front of you
const HIT_AT = 0.42; // fraction of the punch animation where the fist lands
const RESPAWN_AFTER = 4.5;

export class Fights {
  constructor(player, npcs, hud, sounds) {
    this.player = player;
    this.npcs = npcs;
    this.hud = hud;
    this.sounds = sounds;
    this.heat = 0;
    this.quietFor = 99;
    this.pendingPunch = -1;
    this.knockedOutFor = 0;
    this.lastTarget = null;
  }

  get stars() {
    return starsFor(this.heat);
  }

  // Called on a mouse click or the F key.
  punch(cameraYaw) {
    const player = this.player;
    if (player.arrested) return;
    // Aim at the closest person roughly where the camera's looking, if anyone's close.
    const look = { x: -Math.sin(cameraYaw), z: -Math.cos(cameraYaw) };
    const facing = Math.atan2(look.x, look.z);
    const target = this.npcs.nearest(player.position, AUTO_AIM,
      (p) => p.standing && inPunchRange(player.position, facing, p.position, AUTO_AIM, Math.PI / 4));
    if (!player.punch(target?.position)) return;
    this.pendingPunch = player.body.moveLength('punch', 1.8) * HIT_AT;
    this.sounds.swing();
  }

  update(dt) {
    const player = this.player;
    this.quietFor += dt;
    this.heat = coolHeat(this.heat, this.quietFor, dt);

    if (this.pendingPunch >= 0) {
      this.pendingPunch -= dt;
      if (this.pendingPunch < 0) this.land();
    }

    for (const event of this.npcs.drainEvents()) {
      if (event.type === 'player-hurt') {
        this.sounds.thump(0.7);
        this.hud.flashHurt();
      }
    }

    if (player.down) {
      if (this.knockedOutFor === 0) this.hud.showKnockedOut(true);
      this.knockedOutFor += dt;
      if (this.knockedOutFor > RESPAWN_AFTER) {
        player.respawn();
        this.onRespawn?.();
        this.heat = 0;
        this.knockedOutFor = 0;
        this.hud.showKnockedOut(false);
      }
    }

    const target = this.lastTarget;
    if (target && (target.state === 'fight' || this.quietFor < 6) && target.position.distanceTo(player.position) < 25) {
      this.hud.setTarget(target.name, target.health / 100);
    } else {
      this.hud.setTarget(null);
      this.lastTarget = null;
    }
  }

  land() {
    const player = this.player;
    if (player.down || player.arrested) return;
    const victims = this.npcs.people.filter((p) => p.standing && inPunchRange(player.position, player.heading, p.position));
    if (!victims.length) return;
    victims.sort((a, b) => a.position.distanceTo(player.position) - b.position.distanceTo(player.position));
    const victim = victims[0];
    const result = victim.takeHit(PUNCH_DAMAGE, player.position, this.stars);
    if (!result) return;
    if (victim.police && result === 'hit') victim.punchesTaken++;
    this.lastTarget = victim;
    if (victim.shout) {
      this.hud.showDialogue(victim.name, victim.shout, 'scripted for now');
      victim.shout = null;
    }
    if (victim.bounty) {
      // A wanted man: nobody calls the police about this one.
      this.sounds.thump(result === 'knockout' ? 1.3 : 1);
      return;
    }
    this.quietFor = 0;
    this.heat += result === 'knockout' ? HEAT_PER_KNOCKOUT : HEAT_PER_HIT;
    this.sounds.thump(result === 'knockout' ? 1.3 : 1);
    this.npcs.witness(victim.position.clone(), this.stars, victim);
  }
}
