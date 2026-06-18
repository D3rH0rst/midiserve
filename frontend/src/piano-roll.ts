import { KEY_COUNT, WHITE_SPACING, SCROLL_SPEED, isBlack, type Rect } from './piano';
import { PianoView } from './piano-view';

interface ScrollRect { rect: Rect; released: boolean; }

export class PianoRoll {
  private readonly view: PianoView;
  private scrollRects: ScrollRect[][] = Array.from({ length: KEY_COUNT }, () => []);

  constructor(view: PianoView) { this.view = view; }

  noteOn(keyIdx: number): void {
    const r = this.view.getRect(keyIdx);
    this.scrollRects[keyIdx].push({
      rect: { x: r.x, y: r.y - WHITE_SPACING, w: r.w, h: 0 },
      released: false,
    });
  }

  noteOff(keyIdx: number): void {
    const rects = this.scrollRects[keyIdx];
    if (rects.length) rects[rects.length - 1].released = true;
  }

  update(dt: number): void {
    const dy = SCROLL_SPEED * dt;
    for (let i = 0; i < KEY_COUNT; i++) {
      const rects = this.scrollRects[i];
      for (let j = rects.length - 1; j >= 0; j--) {
        const s = rects[j];
        s.rect.y -= dy;
        if (!s.released) s.rect.h += dy;
        if (s.rect.y + s.rect.h < 0) rects.splice(j, 1);
      }
    }
  }

  clear(): void {
    this.scrollRects = Array.from({ length: KEY_COUNT }, () => []);
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#7ec8e3';
    for (let i = 0; i < KEY_COUNT; i++) {
      if (!isBlack(i)) for (const s of this.scrollRects[i]) fillRoundedRect(ctx, s.rect, 5);
    }
    ctx.fillStyle = '#b5d98a';
    for (let i = 0; i < KEY_COUNT; i++) {
      if (isBlack(i)) for (const s of this.scrollRects[i]) fillRoundedRect(ctx, s.rect, 5);
    }
  }
}

function fillRoundedRect(ctx: CanvasRenderingContext2D, rect: Rect, r: number): void {
  if (rect.h <= 0) return;
  const { x, y, w, h } = rect;
  const cr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + cr, y);
  ctx.lineTo(x + w - cr, y);
  ctx.arcTo(x + w, y,     x + w, y + cr,     cr);
  ctx.lineTo(x + w, y + h - cr);
  ctx.arcTo(x + w, y + h, x + w - cr, y + h, cr);
  ctx.lineTo(x + cr, y + h);
  ctx.arcTo(x,     y + h, x,          y + h - cr, cr);
  ctx.lineTo(x,     y + cr);
  ctx.arcTo(x,     y,     x + cr,     y,          cr);
  ctx.closePath();
  ctx.fill();
}
