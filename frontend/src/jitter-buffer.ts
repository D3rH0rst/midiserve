const SAFETY_MARGIN_MS = 20;
const MIN_BUFFER_MS    = 100;
const HISTORY_SIZE     = 100;

export class JitterBuffer {
  private readonly audioCtx: AudioContext;
  private refAudioTime: number | null = null;
  private refTimestamp: bigint | null = null;
  private bufferMs = MIN_BUFFER_MS;
  private excessHistory: number[] = [];

  constructor(audioCtx: AudioContext) { this.audioCtx = audioCtx; }

  schedule(timestamp: bigint): number {
    const now = this.audioCtx.currentTime;

    if (this.refAudioTime === null) {
      this.refAudioTime = now;
      this.refTimestamp = timestamp;
      return now + this.bufferMs / 1000;
    }

    const senderDelta  = Number(timestamp - this.refTimestamp!);
    const arrivalDelta = (now - this.refAudioTime) * 1000;
    const excess       = arrivalDelta - senderDelta;

    this.excessHistory.push(excess);
    if (this.excessHistory.length > HISTORY_SIZE) this.excessHistory.shift();

    const target = Math.max(Math.max(...this.excessHistory) + SAFETY_MARGIN_MS, MIN_BUFFER_MS);
    if (target > this.bufferMs) {
      this.bufferMs = target;
    } else if (this.excessHistory.length === HISTORY_SIZE) {
      this.bufferMs = Math.max(this.bufferMs * 0.995, target);
    }

    const scheduledTime = this.refAudioTime + this.bufferMs / 1000 + senderDelta / 1000;
    return Math.max(scheduledTime, now);
  }
}
