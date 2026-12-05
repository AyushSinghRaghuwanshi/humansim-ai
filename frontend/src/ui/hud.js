// Heads-up display: clock, performance stats, interaction prompt and dialogue panel.

export class Hud {
  constructor() {
    this.clock = document.getElementById('hud-clock');
    this.stats = document.getElementById('hud-stats');
    this.prompt = document.getElementById('hud-prompt');
    this.dialogue = document.getElementById('dialogue');
    this.help = document.getElementById('help');
    this.start = document.getElementById('start');
    this.frames = 0;
    this.acc = 0;
    this.fps = 0;
    this.frameMs = 0;
    this.dialogueTimer = 0;
  }

  tickFps(dt) {
    this.frames++;
    this.acc += dt;
    if (this.acc >= 1) {
      this.fps = this.frames / this.acc;
      this.frameMs = (this.acc / this.frames) * 1000;
      this.frames = 0;
      this.acc = 0;
      return true;
    }
    return false;
  }

  setStats({ quality, npcCount, drawCalls, triangles, timeScale }) {
    this.stats.textContent =
      `${this.fps.toFixed(0)} FPS · ${this.frameMs.toFixed(1)} ms · ${drawCalls} draws · ` +
      `${(triangles / 1000).toFixed(0)}k tris · ${quality} · ${npcCount} NPCs · time ×${timeScale}`;
  }

  setClock(text, night) {
    this.clock.textContent = `${night ? '☾' : '☀'} ${text}`;
  }

  setPrompt(text) {
    this.prompt.textContent = text ?? '';
    this.prompt.style.opacity = text ? 1 : 0;
  }

  showDialogue(name, line, tag) {
    this.dialogue.innerHTML = '';
    const h = document.createElement('div');
    h.className = 'name';
    h.textContent = name;
    const t = document.createElement('span');
    t.className = 'tag';
    t.textContent = tag;
    h.appendChild(t);
    const p = document.createElement('p');
    p.textContent = line;
    this.dialogue.append(h, p);
    this.dialogue.classList.add('visible');
    this.dialogueTimer = 5;
  }

  update(dt) {
    if (this.dialogueTimer > 0) {
      this.dialogueTimer -= dt;
      if (this.dialogueTimer <= 0) this.dialogue.classList.remove('visible');
    }
  }

  toggleHelp() {
    this.help.classList.toggle('hidden');
  }
}
