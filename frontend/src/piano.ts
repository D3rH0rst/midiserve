export const KEY_COUNT       = 88;
export const WHITE_KEY_COUNT = 52;
export const WHITE_SPACING   = 2;
export const SCROLL_SPEED    = 200; // px/s
export const MIDI_OFFSET     = 21;  // key index 0 == MIDI note 21 (A0)

const BLACK_IN_OCT = new Set([1, 4, 6, 9, 11]);

export function isBlack(keyIdx: number): boolean {
  return BLACK_IN_OCT.has(keyIdx % 12);
}

export interface Rect { x: number; y: number; w: number; h: number; }
