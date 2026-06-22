const SAFETY_MARGIN_MS = 20;
const MIN_BUFFER_MS    = 100;
const HISTORY_SIZE     = 100;

export class JitterBuffer {
  private refTime: number | null = null;
  private refTimestamp: bigint | null = null;
  private bufferMs = MIN_BUFFER_MS;
  private excessHistory: number[] = [];

  // Returns a scheduled playback time in seconds (performance.now() / 1000 basis).
  schedule(timestamp: bigint): number {
    const now = performance.now() / 1000;

    if (this.refTime === null) {
      this.refTime      = now;
      this.refTimestamp = timestamp;
      return now + this.bufferMs / 1000;
    }

    const senderDelta  = Number(timestamp - this.refTimestamp!);
    const arrivalDelta = (now - this.refTime) * 1000;
    const excess       = arrivalDelta - senderDelta;

    this.excessHistory.push(excess);
    if (this.excessHistory.length > HISTORY_SIZE) this.excessHistory.shift();

    const target = Math.max(Math.max(...this.excessHistory) + SAFETY_MARGIN_MS, MIN_BUFFER_MS);
    if (target > this.bufferMs) {
      this.bufferMs = target;
    } else if (this.excessHistory.length === HISTORY_SIZE) {
      this.bufferMs = Math.max(this.bufferMs * 0.995, target);
    }

    const scheduledTime = this.refTime + this.bufferMs / 1000 + senderDelta / 1000;
    return Math.max(scheduledTime, now);
  }
}
