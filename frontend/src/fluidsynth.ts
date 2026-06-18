import libJsUrl from '@enikey87/fluidsynth-emscripten/all-in-one?url';

export class FluidSynth {
  private readonly audioCtx: AudioContext;
  private node: AudioWorkletNode | null = null;
  readonly load: Promise<void>;

  constructor(audioCtx: AudioContext, sf2Buffer: ArrayBuffer) {
    this.audioCtx = audioCtx;
    this.load = this.init(sf2Buffer);
  }

  close(): void {
    this.node?.disconnect();
  }

  private async init(sf2Buffer: ArrayBuffer): Promise<void> {
    console.log('[FluidSynth] adding worklet module');
    await this.audioCtx.audioWorklet.addModule('/fluidsynth-worklet.js');
    console.log('[FluidSynth] worklet module added');

    console.log('[FluidSynth] fetching all-in-one bundle');
    const rawSrc = await fetch(libJsUrl).then(r => r.text());
    const strippedSrc = rawSrc.replace(/^\s*export\s+default\s+\w+\s*;\s*$/m, '');

    // The all-in-one bundle has the full-synth WASM embedded as a data URI.
    // The separate libfluidsynth.wasm is a different (file-renderer-only) build,
    // so we must extract and compile the embedded one instead.
    const wasmUriMatch = strippedSrc.match(/"(data:application\/octet-stream;base64,[A-Za-z0-9+/=]+)"/);
    if (!wasmUriMatch) throw new Error('[FluidSynth] embedded WASM not found in bundle');

    console.log('[FluidSynth] decoding + compiling embedded WASM');
    const wasmModule = await fetch(wasmUriMatch[1])
      .then(r => r.arrayBuffer())
      .then(b => WebAssembly.compile(b));

    // Strip the data URI from the source so the postMessage payload is smaller.
    // instantiateWasm bypasses wasmBinaryFile loading, so the empty string is fine.
    const libSrc = strippedSrc.replace(wasmUriMatch[0], '""');
    console.log('[FluidSynth] WASM compiled, libSrc length after strip:', libSrc.length);

    console.log('[FluidSynth] creating AudioWorkletNode');
    this.node = new AudioWorkletNode(this.audioCtx, 'fluidsynth', {
      processorOptions: { libSrc, wasmModule },
    });
    this.node.connect(this.audioCtx.destination);
    console.log('[FluidSynth] node created, audioContext state:', this.audioCtx.state);

    await new Promise<void>((resolve, reject) => {
      let sf2Sent = false;
      this.node!.port.onmessage = ({ data }: MessageEvent<{ type: string; ok?: boolean }>) => {
        if (!sf2Sent && data.type === 'ready') {
          console.log('[FluidSynth] received ready — sending SF2 buffer:', sf2Buffer.byteLength, 'bytes');
          sf2Sent = true;
          this.node!.port.postMessage({ type: 'loadSf2', buffer: sf2Buffer }, [sf2Buffer]);
        } else if (sf2Sent && data.type === 'sfLoaded') {
          console.log('[FluidSynth] sfLoaded ok:', data.ok);
          data.ok ? resolve() : reject(new Error('soundfont failed to load'));
        }
      };
    });

    console.log('[FluidSynth] ready');
  }

  start({ note, velocity, time }: { note: number; velocity: number; time: number }): (t?: number) => void {
    this.send(0x90, note, velocity, time);
    return (stopTime?: number) => this.send(0x80, note, 0, stopTime ?? this.audioCtx.currentTime);
  }

  setCC(cc: number, value: number): void {
    this.send(0xB0, cc, value, this.audioCtx.currentTime);
  }

  private send(status: number, data1: number, data2: number, time: number): void {
    this.node?.port.postMessage({
      type:        'midi',
      targetFrame: Math.round(time * this.audioCtx.sampleRate),
      status,
      data1,
      data2,
    });
  }
}
