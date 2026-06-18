import './style.css';
import { Soundfont } from 'smplr';
import { parsePacket } from './midi';
import { MIDI_OFFSET } from './piano';
import { PianoView } from './piano-view';
import { PianoRoll } from './piano-roll';
import { JitterBuffer } from './jitter-buffer';
import { FluidSynth } from './fluidsynth';

const WS_URL = `ws://${window.location.hostname}:27124`;

// ---- Canvas setup ---------------------------------------------------------

const canvas = document.querySelector<HTMLCanvasElement>('#piano-canvas')!;
const ctx    = canvas.getContext('2d')!;

const view = new PianoView();
const roll = new PianoRoll(view);

function resize() {
  canvas.width  = window.innerWidth;
  canvas.height = window.innerHeight;
  view.layout(window.innerWidth, window.innerHeight);
  roll.clear();
}
window.addEventListener('resize', resize);
resize();

// ---- Animation loop -------------------------------------------------------

let lastTime = 0;
function tick(time: number) {
  const dt = lastTime ? (time - lastTime) / 1000 : 0;
  lastTime = time;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  roll.update(dt);
  roll.draw(ctx);
  view.draw(ctx);

  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---- Synth interface ------------------------------------------------------

interface Synth {
  readonly load: PromiseLike<unknown>;
  start(params: { note: number; velocity: number; time: number }): (time?: number) => void;
  setCC(cc: number, value: number): void;
  close?(): void;
}

function createSynth(audioCtx: AudioContext, sf2Buffer: ArrayBuffer | null): Synth {
  return sf2Buffer
    ? new FluidSynth(audioCtx, sf2Buffer)
    : new Soundfont(audioCtx, { instrument: 'acoustic_grand_piano' });
}

// ---- WebSocket / audio ----------------------------------------------------

interface Session {
  disconnect: () => void;
  setSoundfont: (buffer: ArrayBuffer | null) => void;
}

function connectRoom(
  room:      string,
  audioCtx:  AudioContext,
  sf2Buffer: ArrayBuffer | null,
  onOpen:    () => void,
  onFail:    () => void,
  onClose:   () => void,
): Session {
  let synth: Synth = createSynth(audioCtx, sf2Buffer);
  let synthReady   = synth.load.then(() => {});
  const jitter     = new JitterBuffer(audioCtx);

  const ws      = new WebSocket(`${WS_URL}?room=${room}`);
  ws.binaryType = 'arraybuffer';

  const stopFns = new Map<number, (t?: number) => void>();
  let opened = false;

  ws.addEventListener('open', () => {
    opened = true;
    onOpen();
  });

  ws.addEventListener('error', () => {
    if (!opened) onFail();
  });

  ws.addEventListener('close', () => {
    if (!opened) return;
    for (const stop of stopFns.values()) stop();
    stopFns.clear();
    onClose();
  });

  ws.addEventListener('message', async (e: MessageEvent) => {
    const buf = e.data instanceof Blob ? await e.data.arrayBuffer() : (e.data as ArrayBuffer);
    const pkt = parsePacket(buf);
    if (!pkt) return;

    await synthReady;
    const t    = jitter.schedule(pkt.timestamp);
    const type = pkt.status & 0xF0;
    const note = pkt.data1;
    const vel  = pkt.data2;
    const idx  = note - MIDI_OFFSET;

    if (type === 0x90 && vel > 0) {
      stopFns.get(note)?.(t);
      stopFns.set(note, synth.start({ note, velocity: vel, time: t }));
      view.pressKey(idx);
      roll.noteOn(idx);
    } else if (type === 0x80 || (type === 0x90 && vel === 0)) {
      stopFns.get(note)?.(t);
      stopFns.delete(note);
      view.releaseKey(idx);
      roll.noteOff(idx);
    } else if (type === 0xB0) {
      synth.setCC(pkt.data1, pkt.data2);
    }
  });

  function setSoundfont(buffer: ArrayBuffer | null): void {
    for (const stop of stopFns.values()) stop();
    stopFns.clear();
    view.releaseAllKeys();
    roll.clear();
    synth.close?.();
    synth      = createSynth(audioCtx, buffer);
    synthReady = synth.load.then(() => {});
  }

  return { disconnect: () => ws.close(), setSoundfont };
}

// ---- UI -------------------------------------------------------------------

const overlay        = document.querySelector<HTMLDivElement>('#overlay')!;
const badgeSession   = document.querySelector<HTMLDivElement>('#badge-session')!;
const badgeRoom      = document.querySelector<HTMLSpanElement>('#badge-room')!;
const disconnectBtn  = document.querySelector<HTMLButtonElement>('#disconnect-btn')!;
const roomInput      = document.querySelector<HTMLInputElement>('#room-input')!;
const connectBtn     = document.querySelector<HTMLButtonElement>('#connect-btn')!;
const errorDiv       = document.querySelector<HTMLDivElement>('#error')!;
const sfInput        = document.querySelector<HTMLInputElement>('#sf-input')!;
const sfBtn          = document.querySelector<HTMLButtonElement>('#sf-btn')!;
const sfName         = document.querySelector<HTMLSpanElement>('#sf-name')!;
roomInput.focus();

sfBtn.addEventListener('click', () => sfInput.click());

sfInput.addEventListener('change', async () => {
  const file = sfInput.files?.[0] ?? null;
  sfName.textContent = file?.name ?? 'default';
  if (currentSession && file) {
    currentSession.setSoundfont(await file.arrayBuffer());
  }
});

let currentSession: Session | null = null;

function showOverlay() {
  badgeSession.hidden    = true;
  disconnectBtn.hidden   = true;
  overlay.hidden         = false;
  connectBtn.textContent = 'connect';
  connectBtn.disabled    = false;
  roomInput.disabled     = false;
  view.releaseAllKeys();
  roll.clear();
  roomInput.focus();
}

async function attempt() {
  const room = roomInput.value.trim();
  if (!/^\d{6}$/.test(room)) { errorDiv.textContent = 'enter a 6-digit room code'; return; }
  errorDiv.textContent   = '';
  roomInput.disabled     = true;
  connectBtn.disabled    = true;
  connectBtn.textContent = 'connecting…';

  // Create AudioContext synchronously here, before any await, so the browser
  // treats it as directly triggered by the user gesture and doesn't suspend it.
  const audioCtx = new AudioContext();

  const sf2File   = sfInput.files?.[0] ?? null;
  const sf2Buffer = sf2File ? await sf2File.arrayBuffer() : null;

  currentSession = connectRoom(
    room,
    audioCtx,
    sf2Buffer,
    () => {
      overlay.hidden        = true;
      badgeRoom.textContent = room;
      badgeSession.hidden   = false;
      disconnectBtn.hidden  = false;
    },
    () => {
      errorDiv.textContent = 'could not connect';
      currentSession = null;
      showOverlay();
    },
    () => {
      currentSession = null;
      showOverlay();
    },
  );
}

disconnectBtn.addEventListener('click', () => currentSession?.disconnect());
connectBtn.addEventListener('click', attempt);
roomInput.addEventListener('keydown', e => { if (e.key === 'Enter') attempt(); });
