// AudioWorklet processor for FluidSynth.
// Main thread passes { libSrc, wasmModule } via processorOptions.
// libSrc  — all-in-one Emscripten JS bundle (export default stripped, embedded
//            WASM data URI replaced with "")
// wasmModule — pre-compiled WebAssembly.Module from the all-in-one's embedded WASM

/* global currentFrame, sampleRate */

const BLOCK = 128;
const pending = [];

function cstr(M, s) {
  const p = M._malloc(s.length + 1);
  for (let i = 0; i < s.length; i++) M.HEAPU8[p + i] = s.charCodeAt(i);
  M.HEAPU8[p + s.length] = 0;
  return p;
}

function enqueue(ev) {
  let lo = 0, hi = pending.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    pending[mid].targetFrame <= ev.targetFrame ? (lo = mid + 1) : (hi = mid);
  }
  pending.splice(lo, 0, ev);
}

class FluidSynthProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super(options);
    this._M      = null;
    this._synth  = 0;
    this._sfId   = -1;
    this._lPtr   = 0;
    this._rPtr   = 0;
    this._ready  = false;

    const { libSrc, wasmModule } = options.processorOptions;

    // Evaluate the Emscripten bundle and run it with our WASM module.
    // instantiateWasm bypasses the (now-empty) wasmBinaryFile data URI path.
    const FM = new Function(libSrc + '\nreturn FluidsynthModule;')();
    FM({
      instantiateWasm(imports, cb) {
        WebAssembly.instantiate(wasmModule, imports).then(inst => cb(inst, wasmModule));
        return {};
      },
    }).then(M => {
      const settings = M._new_fluid_settings();
      const kp = cstr(M, 'synth.sample-rate');
      M._fluid_settings_setnum(settings, kp, sampleRate);
      M._free(kp);

      // FLUID_ERR = 3; suppress warnings/info from FluidSynth's console output
      M._fluid_set_log_function(0 /*FLUID_PANIC*/, 0, 0);
      M._fluid_set_log_function(1 /*FLUID_ERR*/,   0, 0);
      M._fluid_set_log_function(2 /*FLUID_WARN*/,  0, 0);
      M._fluid_set_log_function(3 /*FLUID_INFO*/,  0, 0);
      M._fluid_set_log_function(4 /*FLUID_DBG*/,   0, 0);

      this._synth = M._new_fluid_synth(settings);
      this._lPtr  = M._malloc(BLOCK * 4);
      this._rPtr  = M._malloc(BLOCK * 4);
      this._M     = M;
      this._ready = true;
      this.port.postMessage({ type: 'ready' });
    });

    this.port.onmessage = ({ data }) => {
      const M = this._M;
      if (!M) return;

      if (data.type === 'loadSf2') {
        if (this._sfId >= 0) M._fluid_synth_sfunload(this._synth, this._sfId, 1);
        M.FS.writeFile('/sf.sf2', new Uint8Array(data.buffer));
        const pp = cstr(M, '/sf.sf2');
        this._sfId = M._fluid_synth_sfload(this._synth, pp, 1);
        M._free(pp);
        this.port.postMessage({ type: 'sfLoaded', ok: this._sfId >= 0 });
      } else if (data.type === 'midi') {
        enqueue(data);
      }
    };
  }

  process(_inputs, outputs) {
    if (!this._ready) return true;

    const M = this._M, s = this._synth;

    while (pending.length && pending[0].targetFrame <= currentFrame + BLOCK) {
      const { status, data1, data2 } = pending.shift();
      const type = status & 0xF0, ch = status & 0x0F;
      if      (type === 0x90 &&  data2)              M._fluid_synth_noteon(s, ch, data1, data2);
      else if (type === 0x80 || (type === 0x90 && !data2)) M._fluid_synth_noteoff(s, ch, data1);
      else if (type === 0xB0)                        M._fluid_synth_cc(s, ch, data1, data2);
      else if (type === 0xE0)                        M._fluid_synth_pitch_bend(s, ch, (data2 << 7) | data1);
    }

    M._fluid_synth_write_float(s, BLOCK, this._lPtr, 0, 1, this._rPtr, 0, 1);

    // Re-read views each process() call — buffer pointer is stable unless
    // WASM memory grows, but read via M.HEAPF32.buffer so we always see current memory.
    const lView = new Float32Array(M.HEAPF32.buffer, this._lPtr, BLOCK);
    const rView = new Float32Array(M.HEAPF32.buffer, this._rPtr, BLOCK);
    outputs[0]?.[0]?.set(lView);
    outputs[0]?.[1]?.set(rView);

    return true;
  }
}

registerProcessor('fluidsynth', FluidSynthProcessor);
