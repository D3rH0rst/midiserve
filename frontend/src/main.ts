import './style.css';
import { Soundfont } from 'smplr';

const WS_URL = `ws://${window.location.hostname}:27124`;

// Jitter buffer constants
const SAFETY_MARGIN_MS = 20;
const MIN_BUFFER_MS    = 20;
const HISTORY_SIZE     = 100;

// Binary layout matches the C MidiPacket struct (16 bytes):
//   [0..7]  uint64 timestamp  (little-endian)  — ms since midiInStart on sender
//   [8]     uint8  status
//   [9]     uint8  data1
//   [10]    uint8  data2
//   [11..15] padding
const PACKET_SIZE = 16;

interface MidiPacket {
  timestamp: bigint;
  status: number;
  data1: number;
  data2: number;
}

function parsePacket(buf: ArrayBuffer): MidiPacket | null {
  if (buf.byteLength < PACKET_SIZE) return null;
  const view = new DataView(buf);
  return {
    timestamp: view.getBigUint64(0, true),
    status:    view.getUint8(8),
    data1:     view.getUint8(9),
    data2:     view.getUint8(10),
  };
}

function hex(n: number) {
  return '0x' + n.toString(16).padStart(2, '0').toUpperCase();
}

// ---- join screen --------------------------------------------------------

function showJoin(onJoin: (room: string) => void) {
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.innerHTML = `
    <div class="join">
      <h1>midiserve</h1>
      <input id="room-input" type="text" inputmode="numeric"
             maxlength="6" placeholder="000000" autocomplete="off" />
      <button id="connect-btn">connect</button>
      <div class="error" id="error"></div>
    </div>
  `;

  const input  = app.querySelector<HTMLInputElement>('#room-input')!;
  const button = app.querySelector<HTMLButtonElement>('#connect-btn')!;
  const error  = app.querySelector<HTMLDivElement>('#error')!;

  input.focus();

  function attempt() {
    const room = input.value.trim();
    if (!/^\d{6}$/.test(room)) {
      error.textContent = 'enter a 6-digit room code';
      return;
    }
    error.textContent = '';
    onJoin(room);
  }

  button.addEventListener('click', attempt);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') attempt(); });
}

// ---- connected screen ---------------------------------------------------

function showConnected(
  room: string,
  ws: WebSocket,
  synth: Soundfont,
  synthReady: Promise<void>,
  audioCtx: AudioContext,
) {
  const app = document.querySelector<HTMLDivElement>('#app')!;
  app.innerHTML = `
    <div class="connected">
      <div class="status">room <span>${room}</span></div>
      <div class="event-log" id="log"></div>
    </div>
  `;

  const log = app.querySelector<HTMLDivElement>('#log')!;

  // Jitter buffer state
  let refAudioTime: number | null = null;
  let refTimestamp: bigint | null = null;
  let bufferMs = MIN_BUFFER_MS;
  const excessHistory: number[] = [];

  function updateBuffer(packet: MidiPacket): number {
    const now = audioCtx.currentTime;

    if (refAudioTime === null) {
      refAudioTime = now;
      refTimestamp = packet.timestamp;
      return now + bufferMs / 1000;
    }

    const senderDeltaMs  = Number(packet.timestamp - refTimestamp!);
    const arrivalDeltaMs = (now - refAudioTime) * 1000;
    const excessMs       = arrivalDeltaMs - senderDeltaMs;

    excessHistory.push(excessMs);
    if (excessHistory.length > HISTORY_SIZE) excessHistory.shift();

    const maxExcess = Math.max(...excessHistory);
    const target    = Math.max(maxExcess + SAFETY_MARGIN_MS, MIN_BUFFER_MS);

    if (target > bufferMs) {
      bufferMs = target;
    } else if (excessHistory.length === HISTORY_SIZE) {
      bufferMs = Math.max(bufferMs * 0.995, target);
    }

    const senderDeltaMs2 = Number(packet.timestamp - refTimestamp!);
    const scheduledTime  = refAudioTime + bufferMs / 1000 + senderDeltaMs2 / 1000;
    return Math.max(scheduledTime, now);
  }

  const stopFns = new Map<number, (time?: number) => void>();

  ws.addEventListener('message', async (e: MessageEvent) => {
    const buf = e.data instanceof Blob
      ? await e.data.arrayBuffer()
      : (e.data as ArrayBuffer);

    const packet = parsePacket(buf);
    if (!packet) return;

    const entry = document.createElement('div');
    entry.className = 'entry';
    entry.innerHTML =
      `<span class="ts">${packet.timestamp}</span>  ` +
      `<span class="status">${hex(packet.status)}</span>  ` +
      `<span class="data">${hex(packet.data1)} ${hex(packet.data2)}</span>`;
    log.prepend(entry);

    await synthReady;

    const scheduledTime = updateBuffer(packet);
    const statusType    = packet.status & 0xF0;
    const note          = packet.data1;
    const velocity      = packet.data2;

    if (statusType === 0x90 && velocity > 0) {
      stopFns.get(note)?.(scheduledTime);
      stopFns.set(note, synth.start({ note, velocity, time: scheduledTime }));
    } else if (statusType === 0x80 || (statusType === 0x90 && velocity === 0)) {
      stopFns.get(note)?.(scheduledTime);
      stopFns.delete(note);
    } else if (statusType === 0xB0) {
      synth.setCC(packet.data1, packet.data2);
    }
  });

  ws.addEventListener('close', () => {
    const entry = document.createElement('div');
    entry.className = 'entry';
    entry.textContent = '— disconnected —';
    log.prepend(entry);
  });
}

// ---- entry point --------------------------------------------------------

showJoin((room) => {
  const audioCtx = new AudioContext();
  const synth = new Soundfont(audioCtx, { instrument: 'acoustic_grand_piano' });
  const synthReady: Promise<void> = synth.load.then(() => {});

  const ws = new WebSocket(`${WS_URL}?room=${room}`);
  ws.binaryType = 'arraybuffer';

  ws.addEventListener('open', () => showConnected(room, ws, synth, synthReady, audioCtx));

  ws.addEventListener('error', () => {
    document.querySelector<HTMLDivElement>('#error')!.textContent =
      'could not connect to server';
  });
});
