// Everything drawn over the 3D view: clock, health, stars, the person you're fighting,
// prompts, subtitles, district names, the knocked-out screen and the frame stats.
import { MAX_STARS, PLAYER_MAX_HEALTH } from '../combat/rules.js';
import { formatCash } from '../economy/rules.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.clock = $('hud-clock');
    this.healthBar = $('hud-health');
    this.stars = $('hud-stars');
    this.stats = $('hud-stats');
    this.prompt = $('hud-prompt');
    this.dialogue = $('dialogue');
    this.playerDialogue = $('player-dialogue');
    this.help = $('help');
    this.start = $('start');
    this.loading = $('loading');
    this.area = $('area');
    this.hurt = $('hurt');
    this.target = $('target');
    this.knockedOut = $('knocked-out');
    this.speedo = $('speedo');
    this.money = $('hud-money');
    this.busted = $('busted');
    this.fader = $('fade');
    this.notice = $('notice');
    this.big = $('big');
    this.objective = $('objective');
    this.noticeLeft = 0;
    this.bigLeft = 0;
    this.button = this.start.querySelector('button');
    this.frames = 0;
    this.elapsed = 0;
    this.callsInSample = 0;
    this.trianglesInSample = 0;
    this.fps = 0;
    this.frameMs = 0;
    this.dialogueLeft = 0;
    this.areaLeft = 0;
    this.shown = {}; // last values written, so we only touch the DOM on change

    this.stars.replaceChildren(...Array.from({ length: MAX_STARS }, () => {
      const star = document.createElement('span');
      star.textContent = '★';
      return star;
    }));
  }

  changed(key, value) {
    if (this.shown[key] === value) return false;
    this.shown[key] = value;
    return true;
  }

  setLoading(text) {
    this.loading.textContent = text ?? '';
    this.button.disabled = Boolean(text);
  }

  // Returns true roughly once a second, when the numbers have been refreshed.
  tickFps(dt, { calls, triangles }) {
    this.frames++;
    this.elapsed += dt;
    this.callsInSample += calls;
    this.trianglesInSample += triangles;
    if (this.elapsed < 1) return false;
    this.fps = this.frames / this.elapsed;
    this.frameMs = (this.elapsed / this.frames) * 1000;
    this.drawCalls = Math.round(this.callsInSample / this.frames);
    this.triangles = Math.round(this.trianglesInSample / this.frames);
    this.frames = 0;
    this.elapsed = 0;
    this.callsInSample = 0;
    this.trianglesInSample = 0;
    return true;
  }

  setStats({ fps, frameMs, drawCalls, triangles, quality, npcCount, carCount, timeScale }) {
    this.stats.textContent = `${fps.toFixed(0)} FPS · ${frameMs.toFixed(1)} ms · ${drawCalls} draws · `
      + `${(triangles / 1000).toFixed(0)}k tris · ${quality} · ${npcCount} people · ${carCount} cars · time ×${timeScale}`;
  }

  setClock(text, night) {
    if (this.changed('clock', text)) this.clock.textContent = text;
    if (this.changed('night', night)) this.clock.classList.toggle('night', night);
  }

  setHealth(health) {
    const pct = Math.round((health / PLAYER_MAX_HEALTH) * 100);
    if (!this.changed('health', pct)) return;
    this.healthBar.style.width = `${pct}%`;
    this.healthBar.parentElement.classList.toggle('low', pct < 25);
  }

  // km/h while driving; null hides it.
  setSpeed(kmh) {
    const text = kmh == null ? '' : `${Math.round(kmh)} km/h`;
    if (!this.changed('speed', text)) return;
    this.speedo.textContent = text;
    this.speedo.classList.toggle('hidden', kmh == null);
  }

  // delta: how much it just changed by, to flash green or red.
  setMoney(cash, delta = 0) {
    this.money.textContent = formatCash(cash);
    if (!delta) return;
    this.money.classList.remove('gain', 'loss');
    void this.money.offsetWidth; // restart the flash animation
    this.money.classList.add(delta > 0 ? 'gain' : 'loss');
  }

  // How many things are in the player's pocket, under the money (P lists them).
  setPocket(pocket) {
    if (!this.pocket) {
      this.pocket = document.createElement('div');
      this.pocket.id = 'hud-pocket';
      this.pocket.style.cssText = 'font-size:13px;opacity:0.85;margin-top:2px;';
      this.money.after(this.pocket);
    }
    this.pocket.textContent = pocket.total ? `Pocket: ${pocket.total} item${pocket.total === 1 ? '' : 's'} (P)` : '';
    this.pocket.title = pocket.describe();
  }

  showBusted(on) {
    this.busted.classList.toggle('hidden', !on);
  }

  // Fade the whole screen to black and back.
  fade(on) {
    this.fader.classList.toggle('on', on);
  }

  // A short line at the top of the screen.
  showNotice(text) {
    this.notice.textContent = text;
    this.notice.classList.add('show');
    this.noticeLeft = 3;
  }

  // The big centred title for mission start, pass and fail.
  showBig(title, sub = '') {
    this.big.querySelector('.title').textContent = title;
    this.big.querySelector('.sub').textContent = sub;
    this.big.classList.add('show');
    this.bigLeft = 3.2;
  }

  // What to do now, with a countdown; null hides it.
  setObjective(text, secondsLeft = 0) {
    const s = Math.max(0, Math.ceil(secondsLeft));
    const key = text ? `${text}|${s}` : '';
    if (!this.changed('objective', key)) return;
    this.objective.classList.toggle('hidden', !text);
    if (!text) return;
    this.objective.querySelector('.what').textContent = text;
    this.objective.querySelector('.time').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    this.objective.classList.toggle('hurry', s <= 10);
  }

  setStars(count) {
    if (!this.changed('stars', count)) return;
    [...this.stars.children].forEach((star, i) => star.classList.toggle('on', i < count));
  }

  setTarget(name, fraction = 0) {
    const key = name ? `${name}:${fraction.toFixed(2)}` : '';
    if (!this.changed('target', key)) return;
    this.target.classList.toggle('hidden', !name);
    if (!name) return;
    this.target.querySelector('.who').textContent = name;
    this.target.querySelector('.bar > div').style.width = `${Math.round(fraction * 100)}%`;
  }

  flashHurt() {
    this.hurt.classList.add('on');
    requestAnimationFrame(() => requestAnimationFrame(() => this.hurt.classList.remove('on')));
  }

  showKnockedOut(on) {
    this.knockedOut.classList.toggle('hidden', !on);
    document.body.classList.toggle('ko', on);
  }

  showArea(name) {
    this.area.textContent = name;
    this.area.classList.add('show');
    this.areaLeft = 3.5;
  }

  setPrompt(text) {
    if (!this.changed('prompt', text ?? '')) return;
    this.prompt.textContent = text ?? '';
    this.prompt.style.opacity = text ? 1 : 0;
  }

  showDialogue(name, line, tag) {
    const who = document.createElement('span');
    who.className = 'name';
    who.textContent = `${name}: `;
    const label = document.createElement('span');
    label.className = 'tag';
    label.textContent = tag;
    this.dialogue.replaceChildren(who, document.createTextNode(line), label);
    this.dialogue.classList.add('visible');
    this.dialogueLeft = 5;
  }

  showPlayerDialogue(status, { heard = '', reply = '', seconds = Infinity } = {}) {
    this.playerDialogue.hidden = !status && !heard && !reply;
    const [label, player, resident] = this.playerDialogue.children;
    label.textContent = status;
    player.textContent = heard ? `You: ${heard}` : '';
    resident.textContent = reply;
    this.playerDialogueLeft = seconds;
  }

  update(dt) {
    if (this.playerDialogueLeft > 0) {
      this.playerDialogueLeft -= dt;
      if (this.playerDialogueLeft <= 0) this.playerDialogue.hidden = true;
    }
    if (this.dialogueLeft > 0) {
      this.dialogueLeft -= dt;
      if (this.dialogueLeft <= 0) this.dialogue.classList.remove('visible');
    }
    if (this.noticeLeft > 0) {
      this.noticeLeft -= dt;
      if (this.noticeLeft <= 0) this.notice.classList.remove('show');
    }
    if (this.bigLeft > 0) {
      this.bigLeft -= dt;
      if (this.bigLeft <= 0) this.big.classList.remove('show');
    }
    if (this.areaLeft > 0) {
      this.areaLeft -= dt;
      if (this.areaLeft <= 0) this.area.classList.remove('show');
    }
  }

  toggleHelp() {
    this.help.classList.toggle('hidden');
  }
}
