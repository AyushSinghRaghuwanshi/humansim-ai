import { QUALITY_PRESETS, saveSettings } from '../config.js';

export class PauseMenu {
  constructor(settings, { resume, applyLive, reload }) {
    this.dialog = document.getElementById('pause-menu');
    this.message = document.getElementById('capture-message');
    this.resumeButton = document.getElementById('resume-game');
    this.form = this.dialog.querySelector('form');
    const live = ['sensitivityX', 'sensitivityY', 'cameraDistance', 'audioVolume', 'invertY', 'showFps', 'residentController', 'signalPolicy', 'decisionSeconds'];
    for (const key of [...live, 'quality', 'npcCount']) {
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
      else if (input.name === 'residentController' || input.name === 'signalPolicy') settings[input.name] = input.value;
      else settings[input.name] = input.valueAsNumber;
      saveSettings(settings);
      applyLive();
    });
    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      settings.quality = QUALITY_PRESETS[this.form.elements.quality.value];
      settings.npcCount = this.form.elements.npcCount.valueAsNumber;
      reload();
    });
    this.resumeButton.addEventListener('click', () => {
      this.hide();
      resume();
    });
    this.dialog.addEventListener('cancel', (event) => event.preventDefault());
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
