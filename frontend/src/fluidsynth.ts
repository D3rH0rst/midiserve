// Singleton WASM module — loaded once, reused across FluidSynth instances.
let _mod: any        = null;
let _modLoad: Promise<any> | null = null;
let _started         = false;

async function getModule(): Promise<any> {
  if (_mod) return _mod;
  if (_modLoad) return _modLoad;
  _modLoad = (async () => {
    // synth.js lives in frontend/public/ — served as a static file, not
    // bundled by Vite.  Using a variable prevents TypeScript from trying to
    // resolve the path statically; @vite-ignore tells Vite to skip it too.
    const url = '/synth.js';
    const { default: create } = await import(/* @vite-ignore */ url);
    _mod = await create();
    return _mod;
  })();
  return _modLoad;
}

export class FluidSynth {
  readonly load: Promise<void>;

  constructor(sf2Buffer: ArrayBuffer | null) {
    this.load = this._init(sf2Buffer);
  }

  private async _init(sf2Buffer: ArrayBuffer | null): Promise<void> {
    const mod = await getModule();

    let sf2Bytes: Uint8Array;
    if (sf2Buffer) {
      sf2Bytes = new Uint8Array(sf2Buffer);
    } else {
      const r = await fetch('/default.sf2');
      if (!r.ok) throw new Error('default.sf2 not found — run: cmake --build . --target wasm_synth');
      sf2Bytes = new Uint8Array(await r.arrayBuffer());
    }

    mod.FS.writeFile('/sf.sf2', sf2Bytes);

    if (!_started) {
      mod.callMain(['/sf.sf2']);
      _started = true;
    } else {
      mod._synth_load_sf2();
    }
  }

  // Returns a stop-function.  Both the note-on and the stop can be scheduled
  // into the future via performance.now()-based timestamps (seconds).
  start({ note, velocity, time }: { note: number; velocity: number; time: number }): (stopTime?: number) => void {
    const delayMs = Math.max(0, time - performance.now() / 1000) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      timer = null;
      _mod?._synth_send_midi(0x90, note, velocity);
    }, delayMs);
    return (stopTime?: number) => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
        return;
      }
      const stopDelayMs = stopTime !== undefined
        ? Math.max(0, stopTime - performance.now() / 1000) * 1000
        : 0;
      setTimeout(() => _mod?._synth_send_midi(0x80, note, 0), stopDelayMs);
    };
  }

  setCC(cc: number, value: number): void {
    _mod?._synth_send_midi(0xB0, cc, value);
  }

  close(): void {
    // The WASM module and audio thread persist across instances.
  }
}
