export class PlayerTurn {
  current = null;

  begin(resident) {
    this.cancel();
    const controller = new AbortController();
    this.current = { resident, controller, signal: controller.signal };
    return this.current;
  }

  // Old promise continuations must never update the current conversation.
  end(turn) {
    if (this.current !== turn) return;
    this.current = null;
  }

  cancel() {
    const turn = this.current;
    this.current = null;
    turn?.controller.abort();
  }
}
