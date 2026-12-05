// In-game performance benchmark (section 32 of the brief). Open the game with ?bench, e.g.
//   /?bench&npcs=70&quality=medium&controller=learned
// The camera holds the opening spot and pans slowly; after a 5 s warm-up, 20 s are measured.
// The result is shown on screen, logged, and left in window.__bench.
//
// What is measured: whole-frame wall time between animation frames (FPS and percentiles), the
// CPU time of the simulation update and of the render call, the resident policy's batch
// inference time, draw calls and triangles, and the JS heap where the browser reports it. GPU
// time is not measured separately; it shows up only through frame time.

const WARMUP = 5;
const MEASURE = 20;

export class Benchmark {
  constructor({ settings, director, renderer, params }) {
    Object.assign(this, { settings, director, renderer });
    this.config = {
      npcs: settings.npcCount, cars: settings.carCount, parked: settings.parkedCount ?? 0, traffic: settings.trafficDensity ?? null,
      quality: settings.quality.name,
      controller: settings.residentController, model: settings.residentModel, llm: settings.localModel,
      signals: settings.signalPolicy, events: settings.townEvents, label: params.get('bench') || 'default',
    };
    this.time = 0;
    this.frames = [];
    this.sim = [];
    this.render = [];
    this.inference = [];
    this.draws = [];
    this.triangles = [];
    this.done = false;
    this.box = document.createElement('pre');
    this.box.className = 'bench-result';
    this.box.textContent = `Benchmark: warming up (${WARMUP} s)…`;
    document.body.append(this.box);
  }

  frame(elapsed, simMs, renderMs) {
    if (this.done || elapsed <= 0 || elapsed > 1) return;
    this.time += elapsed;
    if (this.time < WARMUP) return;
    this.frames.push(elapsed * 1000);
    this.sim.push(simMs);
    this.render.push(renderMs);
    this.draws.push(this.renderer.info.render.calls);
    this.triangles.push(this.renderer.info.render.triangles);
    if (this.director.lastInferenceMs > 0) this.inference.push(this.director.lastInferenceMs);
    if (this.time >= WARMUP + MEASURE) this.finish();
    else this.box.textContent = `Benchmark: measuring ${Math.ceil(WARMUP + MEASURE - this.time)} s…`;
  }

  finish() {
    this.done = true;
    const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? null; };
    const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const worst = [...this.frames].sort((a, b) => b - a).slice(0, Math.max(1, Math.floor(this.frames.length / 100)));
    let gpu = 'unknown';
    try {
      const gl = this.renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch { /* not exposed */ }
    const result = {
      config: this.config,
      frames: this.frames.length,
      fps_mean: 1000 / mean(this.frames),
      fps_1pct_low: 1000 / mean(worst),
      frame_ms: { p50: q(this.frames, 0.5), p95: q(this.frames, 0.95), p99: q(this.frames, 0.99), max: Math.max(...this.frames) },
      simulation_cpu_ms: { mean: mean(this.sim), p95: q(this.sim, 0.95) },
      render_cpu_ms: { mean: mean(this.render), p95: q(this.render, 0.95) },
      policy_batch_ms: { mean: mean(this.inference), samples: this.inference.length },
      draw_calls: mean(this.draws),
      triangles: mean(this.triangles),
      js_heap_mb: performance.memory ? performance.memory.usedJSHeapSize / 2 ** 20 : null,
      hardware: { logical_cpus: navigator.hardwareConcurrency, device_memory_gb: navigator.deviceMemory ?? null, gpu,
        viewport: `${innerWidth}x${innerHeight}`, pixel_ratio: this.renderer.getPixelRatio(), visible: document.visibilityState },
    };
    window.__bench = result;
    console.info('HumanSim benchmark', JSON.stringify(result));
    this.box.textContent = [
      `Benchmark ${this.config.label}: ${this.config.npcs} residents · ${this.config.cars} moving + ${this.config.parked} parked vehicles · ${this.config.quality} · ${this.config.controller}${this.config.llm ? ' + LLM' : ''}`,
      `FPS ${result.fps_mean.toFixed(1)} mean · ${result.fps_1pct_low.toFixed(1)} 1% low`,
      `Frame ms p50 ${result.frame_ms.p50.toFixed(1)} · p95 ${result.frame_ms.p95.toFixed(1)} · p99 ${result.frame_ms.p99.toFixed(1)}`,
      `Simulation ${result.simulation_cpu_ms.mean.toFixed(2)} ms · render call ${result.render_cpu_ms.mean.toFixed(2)} ms · policy batch ${result.policy_batch_ms.mean?.toFixed(3) ?? 'n/a'} ms`,
      `Draw calls ${Math.round(result.draw_calls)} · triangles ${Math.round(result.triangles).toLocaleString()} · GPU ${gpu}`,
    ].join('\n');
  }
}
