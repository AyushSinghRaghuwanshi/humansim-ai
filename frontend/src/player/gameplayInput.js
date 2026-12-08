// Gameplay begins only after the browser confirms pointer lock.
export class GameplayInput {
  constructor(canvas, { onCapture, onLook, onError }, page = document, browser = window) {
    this.canvas = canvas;
    this.page = page;
    this.keys = new Set();
    this.captured = false;
    this.requested = false;
    this.onCapture = onCapture;

    page.addEventListener('pointerlockchange', () => {
      if (page.pointerLockElement === canvas) {
        if (!this.requested) {
          page.exitPointerLock();
          return;
        }
        this.requested = false;
        this.ignoreFirstMove = true;
        this.captured = true;
        onCapture(true);
      } else {
        this.pause(onCapture);
      }
    });
    const failed = () => {
      if (!this.requested) return;
      this.requested = false;
      onError('Mouse capture failed. Click Resume to retry, or open the game directly in a desktop browser.');
    };
    page.addEventListener('pointerlockerror', failed);
    this.failed = failed;

    page.addEventListener('mousemove', (event) => {
      if (!this.captured || page.pointerLockElement !== canvas) return;
      if (this.ignoreFirstMove) {
        this.ignoreFirstMove = false;
        return;
      }
      onLook(event.movementX, event.movementY);
    });
    browser.addEventListener('keydown', (event) => {
      if (!this.captured) return;
      if (event.code === 'Escape') {
        event.preventDefault();
        this.pause(onCapture);
      } else {
        if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
        this.keys.add(event.code);
      }
    });
    browser.addEventListener('keyup', (event) => this.keys.delete(event.code));
    browser.addEventListener('blur', () => this.pause(onCapture));
    page.addEventListener('visibilitychange', () => {
      if (page.hidden) this.pause(onCapture);
    });
  }

  capture() {
    if (this.requested || this.captured) return;
    // Development only: ?nolock plays without mouse capture, for browsers that refuse it
    // (such as an embedded preview), so talking and driving can still be tested.
    if (import.meta.env?.DEV && new URLSearchParams(location.search).has('nolock')) {
      this.captured = true;
      this.onCapture(true);
      return;
    }
    this.requested = true;
    try {
      if (!this.canvas.requestPointerLock) {
        this.failed();
        return;
      }
      this.canvas.requestPointerLock()?.catch(this.failed);
    } catch {
      this.failed();
    }
  }

  pause(onCapture) {
    const wasActive = this.captured || this.requested;
    this.requested = false;
    this.keys.clear();
    this.captured = false;
    if (this.page.pointerLockElement === this.canvas) this.page.exitPointerLock();
    if (wasActive) onCapture(false);
  }
}
