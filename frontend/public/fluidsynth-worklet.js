// AudioWorklet processor backed by FluidSynth WASM.
// libfluidsynth-*.js must be addModule'd before this file — it defines FluidsynthModule.

/* global currentFrame, sampleRate */

const BLOCK = 128;

let M         = null; // FluidSynth Emscripten module, set once WASM is ready
let synth     = 0;
let sfId      = -1;
let leftPtr   = 0;
let rightPtr  = 0;
let leftView  = null;
let rightView = null;

const pending = []; // { targetFrame, status, data1, data2 }, sorted ascending

// AudioWorklet scope doesn't expose atob; polyfill it before calling FluidsynthModule.
if (typeof atob === 'undefined') {
  const TABLE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const LUT = new Uint8Array(256);
  for (let i = 0; i < 64; i++) LUT[TABLE.charCodeAt(i)] = i;

  globalThis.atob = (b64) => {
    b64 = b64.replace(/=+$/, '');
    const n = b64.length;
    const out = new Uint8Array(Math.floor(n * 3 / 4));
    let p = 0;
    for (let i = 0; i < n; i += 4) {
      const a = LUT[b64.charCodeAt(i)],     b = LUT[b64.charCodeAt(i + 1)];
      const c = LUT[b64.charCodeAt(i + 2)], d = LUT[b64.charCodeAt(i + 3)];
      out[p++] = (a << 2) | (b >> 4);
      if (i + 2 < n) out[p++] = ((b & 15) << 4) | (c >> 2);
      if (i + 3 < n) out[p++] = ((c &  3) << 6) | d;
    }
    // Return binary string as real atob does
    let str = '';
    for (let i = 0; i < p; i += 8192)
      str += String.fromCharCode(...out.subarray(i, i + 8192));
    return str;
  };
}

// Kick off WASM initialisation at module load time.
// FluidsynthModule() returns the module synchronously but the WASM compiles
// asynchronously; module.ready is the promise that resolves when it's done.
if (typeof FluidsynthModule !== 'undefined') {
  // FluidsynthModule({}) returns moduleArg.ready, a Promise that resolves with the module.
  FluidsynthModule({})
    .then(module => { M = module; })
    .catch(err => console.error('[fluidsynth-worklet] WASM init failed:', err));
} else {
  console.error('[fluidsynth-worklet] FluidsynthModule not found — was libfluidsynth loaded first?');
}

// ---- helpers ------------------------------------------------------------

function cstr(str) {
  const bytes = new TextEncoder().encode(str + '\0');
  const ptr = M._malloc(bytes.length);
  new Uint8Array(M.HEAPU8.buffer, ptr, bytes.length).set(bytes);
  return ptr;
}

function withCStr(str, fn) {
  const ptr = cstr(str);
  try { return fn(ptr); } finally { M._free(ptr); }
}

function tryInit() {
  if (!M?._fluid_synth_new) return false;

  const settings = M._fluid_settings_new();
  withCStr('synth.sample-rate', p => M._fluid_settings_setnum(settings, p, sampleRate));

  synth    = M._fluid_synth_new(settings);
  leftPtr  = M._malloc(BLOCK * 4);
  rightPtr = M._malloc(BLOCK * 4);
  leftView  = new Float32Array(M.HEAPF32.buffer, leftPtr,  BLOCK);
  rightView = new Float32Array(M.HEAPF32.buffer, rightPtr, BLOCK);
  return true;
}

function enqueue(event) {
  let lo = 0, hi = pending.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    pending[mid].targetFrame <= event.targetFrame ? (lo = mid + 1) : (hi = mid);
  }
  pending.splice(lo, 0, event);
}

// ---- processor ----------------------------------------------------------

class FluidSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._ready = false;
    this.port.onmessage = ({ data }) => {
      switch (data.type) {
        case 'loadSf2': {
          if (sfId >= 0) M._fluid_synth_sfunload(synth, sfId, 1);
          M.FS.writeFile('/sf.sf2', new Uint8Array(data.buffer));
          sfId = withCStr('/sf.sf2', p => M._fluid_synth_sfload(synth, p, 1));
          this.port.postMessage({ type: 'sfLoaded', ok: sfId >= 0 });
          break;
        }
        case 'midi':
          enqueue(data);
          break;
      }
    };
  }

  process(_inputs, outputs) {
    if (!this._ready) {
      this._ready = tryInit();
      if (this._ready) this.port.postMessage({ type: 'ready' });
      else return true;
    }

    while (pending.length && pending[0].targetFrame <= currentFrame + BLOCK) {
      const { status, data1, data2 } = pending.shift();
      const type = status & 0xF0;
      const ch   = status & 0x0F;
      if      (type === 0x90 && data2 > 0)                M._fluid_synth_noteon(synth, ch, data1, data2);
      else if (type === 0x80 || (type === 0x90 && !data2)) M._fluid_synth_noteoff(synth, ch, data1);
      else if (type === 0xB0)                              M._fluid_synth_cc(synth, ch, data1, data2);
      else if (type === 0xE0)                              M._fluid_synth_pitch_bend(synth, ch, (data2 << 7) | data1);
    }

    M._fluid_synth_write_float(synth, BLOCK, leftPtr, 0, 1, rightPtr, 0, 1);

    outputs[0]?.[0]?.set(leftView);
    outputs[0]?.[1]?.set(rightView);

    return true;
  }
}

registerProcessor('fluidsynth', FluidSynthProcessor);
