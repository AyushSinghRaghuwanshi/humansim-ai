import { QUALITY_PRESETS, saveSettings } from '../config.js';

export class PauseMenu {
  constructor(settings, { resume, applyLive, reload, scenario }) {
    this.dialog = document.getElementById('pause-menu');
    this.message = document.getElementById('capture-message');
    this.resumeButton = document.getElementById('resume-game');
    this.form = this.dialog.querySelector('form');
    const live = ['sensitivityX', 'sensitivityY', 'cameraDistance', 'audioVolume', 'invertY', 'cameraFollow', 'showFps', 'residentController', 'signalPolicy', 'decisionSeconds',
      'residentModel', 'dispatchStrategy', 'townEvents'];
    for (const key of [...live, 'quality', 'npcCount', 'trafficDensity']) {
      const input = this.form.elements[key];
      if (input.type === 'checkbox') input.checked = settings[key];
      else input.value = key === 'quality' ? settings.quality.name : settings[key];
    }
    const showValues = () => {
      for (const output of this.form.querySelectorAll('output')) {
        const key = output.htmlFor.value;
        const value = this.form.elements[key].valueAsNumber;
        output.value = key === 'audioVolume' ? `${Math.round(value * 100)}%`
          : key === 'cameraDistance' ? `${value.toFixed(1)} m`
            : key === 'decisionSeconds' ? `${value} s`
            : key === 'npcCount' ? String(value) : `${value.toFixed(1)}×`;
      }
    };
    this.syncDistance = () => {
      this.form.elements.cameraDistance.value = settings.cameraDistance;
      showValues();
    };
    showValues();
    this.form.addEventListener('input', (event) => {
      showValues();
      const input = event.target;
      if (!live.includes(input.name)) return;
      if (input.type === 'checkbox') settings[input.name] = input.checked;
      else if (input.tagName === 'SELECT') settings[input.name] = input.value;
      else settings[input.name] = input.valueAsNumber;
      saveSettings(settings);
      applyLive();
    });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      settings.quality = QUALITY_PRESETS[this.form.elements.quality.value];
      settings.npcCount = this.form.elements.npcCount.valueAsNumber;
      settings.trafficDensity = this.form.elements.trafficDensity.value;
      reload();
    });
    this.resumeButton.addEventListener('click', () => {
      this.hide();
      resume();
    });
    this.dialog.addEventListener('cancel', (event) => event.preventDefault());
    // Scenario buttons start a town event now (the inspector's timeline shows how it plays out).
    for (const button of this.dialog.querySelectorAll('[data-scenario]')) {
      button.addEventListener('click', () => {
        const result = scenario?.(button.dataset.scenario);
        this.message.textContent = result ? `Started: ${result}. Resume and press I to watch it in the timeline.` : 'That event cannot start right now (e.g. a gathering at night).';
      });
    }
  }

  show(message = '') {
    this.message.textContent = message;
    this.syncDistance();
    if (!this.dialog.open) this.dialog.showModal();
    this.resumeButton.focus();
  }

  hide() {
    if (this.dialog.open) this.dialog.close();
  }
}
