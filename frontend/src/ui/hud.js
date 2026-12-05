// Clock, frame stats, the "press E" prompt and the dialogue box.

export class Hud {
  constructor() {
    this.clock = document.getElementById('hud-clock');
    this.stats = document.getElementById('hud-stats');
    this.prompt = document.getElementById('hud-prompt');
    this.dialogue = document.getElementById('dialogue');
    this.help = document.getElementById('help');
    this.start = document.getElementById('start');
    this.loading = document.getElementById('loading');
    this.button = this.start.querySelector('button');
    this.frames = 0;
    this.elapsed = 0;
    this.fps = 0;
    this.frameMs = 0;
    this.dialogueLeft = 0;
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

  setStats({ fps, frameMs, drawCalls, triangles, quality, npcCount, timeScale }) {
    this.stats.textContent = `${fps.toFixed(0)} FPS · ${frameMs.toFixed(1)} ms · ${drawCalls} draws · `
      + `${(triangles / 1000).toFixed(0)}k tris · ${quality} · ${npcCount} NPCs · time ×${timeScale}`;
  }

  setClock(text, night) {
    this.clock.textContent = `${night ? '☾' : '☀'} ${text}`;
  }

  setPrompt(text) {
    this.prompt.textContent = text ?? '';
    this.prompt.style.opacity = text ? 1 : 0;
  }

  showDialogue(name, line, tag) {
    const header = document.createElement('div');
    header.className = 'name';
    header.textContent = name;
    const label = document.createElement('span');
    label.className = 'tag';
    label.textContent = tag;
    header.appendChild(label);
    const text = document.createElement('p');
    text.textContent = line;
    this.dialogue.replaceChildren(header, text);
    this.dialogue.classList.add('visible');
    this.dialogueLeft = 5;
  }

  update(dt) {
    if (this.dialogueLeft <= 0) return;
    this.dialogueLeft -= dt;
    if (this.dialogueLeft <= 0) this.dialogue.classList.remove('visible');
  }

  toggleHelp() {
    this.help.classList.toggle('hidden');
  }
}
