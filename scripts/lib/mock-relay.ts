// Simulator state only. It models pulses, never physical gate position.
export class MockRelay {
  private offAt = 0;
  private pending?: ReturnType<typeof setTimeout>;

  get active() {
    return Date.now() < this.offAt;
  }

  pulse() {
    const was_on = this.active;
    this.cancelPending();
    this.offAt = Date.now() + 500;
    return { was_on };
  }

  pedestrian() {
    if (this.pending || this.active) throw new Error('PEDESTRIAN_BUSY');
    this.pulse();
    this.pending = setTimeout(() => this.pulse(), 8000);
    return { accepted: true, delay_ms: 8000 };
  }

  cancelPending() {
    clearTimeout(this.pending);
    this.pending = undefined;
  }
}
