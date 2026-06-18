import { KEY_COUNT, WHITE_KEY_COUNT, WHITE_SPACING, isBlack, type Rect } from './piano';

export class PianoView {
  private keyRects: Rect[] = new Array(KEY_COUNT);
  private activeNotes = new Set<number>();

  layout(width: number, height: number): void {
    const whiteW = (width - WHITE_SPACING * (WHITE_KEY_COUNT - 1)) / WHITE_KEY_COUNT;
    const whiteH = whiteW * 5;
    const blackW = whiteW * (2 / 3);
    const blackH = whiteH * 0.6;

    let wx = 0;
    let lastWhiteX = 0;

    for (let i = 0; i < KEY_COUNT; i++) {
      if (!isBlack(i)) {
        this.keyRects[i] = { x: wx, y: height - whiteH, w: whiteW, h: whiteH };
        lastWhiteX = wx;
        wx += whiteW + WHITE_SPACING;
      } else {
        const bx = lastWhiteX + whiteW + WHITE_SPACING / 2 - blackW / 2;
        this.keyRects[i] = { x: bx, y: height - whiteH - 1, w: blackW, h: blackH };
      }
    }
  }

  getRect(keyIdx: number): Rect { return this.keyRects[keyIdx]; }

  pressKey(keyIdx: number): void    { this.activeNotes.add(keyIdx); }
  releaseKey(keyIdx: number): void  { this.activeNotes.delete(keyIdx); }
  releaseAllKeys(): void            { this.activeNotes.clear(); }

  draw(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < KEY_COUNT; i++) {
      if (isBlack(i)) continue;
      ctx.fillStyle = this.activeNotes.has(i) ? '#7ec8e3' : '#e8e8e8';
      const r = this.keyRects[i];
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    for (let i = 0; i < KEY_COUNT; i++) {
      if (!isBlack(i)) continue;
      ctx.fillStyle = this.activeNotes.has(i) ? '#b5d98a' : '#1c1c1c';
      const r = this.keyRects[i];
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
  }
}
