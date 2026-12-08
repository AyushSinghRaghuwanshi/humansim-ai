const LIMIT = 40;

// Voice diagnostics are opt-in and live only in this tab. No audio is retained.
export function createChatTrace() {
  if (!new URLSearchParams(location.search).has('chatdebug')) return null;
  const turns = [];
  const panel = document.createElement('details');
  panel.style.cssText = 'position:fixed;top:8px;right:8px;z-index:100;background:#14202a;color:#fff;padding:8px;max-width:min(620px,90vw);font:12px monospace';
  const title = document.createElement('summary');
  title.textContent = 'Voice timing';
  const download = document.createElement('button');
  download.textContent = 'Save JSON';
  download.onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(turns, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'humansim-voice-turns.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const log = document.createElement('pre');
  log.style.cssText = 'max-height:42vh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere';
  panel.append(title, download, log);
  document.body.append(panel);
  panel.addEventListener('toggle', redraw);

  function redraw() {
    title.textContent = `Voice timing (${turns.length} turns)`;
    if (panel.open) log.textContent = JSON.stringify(turns.slice(-3), null, 2);
  }

  return (resident, input = 'microphone') => {
    const started = performance.now();
    const turn = { resident, input, events: [] };
    turns.push(turn);
    if (turns.length > LIMIT) turns.shift();
    redraw();
    return (event, detail) => {
      turn.events.push({ event, ms: Math.round(performance.now() - started), detail });
      redraw();
    };
  };
}
