// Everything drawn over the 3D view: clock, health, stars, the person you're fighting,
// prompts, subtitles, district names, the knocked-out screen and the frame stats.
import { MAX_STARS, PLAYER_MAX_HEALTH } from '../combat/rules.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.clock = $('hud-clock');
    this.healthBar = $('hud-health');
    this.stars = $('hud-stars');
    this.stats = $('hud-stats');
    this.prompt = $('hud-prompt');
    this.dialogue = $('dialogue');
    this.help = $('help');
    this.start = $('start');
    this.loading = $('loading');
    this.area = $('area');
    this.hurt = $('hurt');
    this.target = $('target');
    this.knockedOut = $('knocked-out');
    this.speedo = $('speedo');
    this.button = this.start.querySelector('button');
    this.frames = 0;
    this.elapsed = 0;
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
  tickFps(dt) {
    this.frames++;
    this.elapsed += dt;
    if (this.elapsed < 1) return false;
    this.fps = this.frames / this.elapsed;
    this.frameMs = (this.elapsed / this.frames) * 1000;
    this.frames = 0;
    this.elapsed = 0;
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

  update(dt) {
    if (this.dialogueLeft > 0) {
      this.dialogueLeft -= dt;
      if (this.dialogueLeft <= 0) this.dialogue.classList.remove('visible');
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
