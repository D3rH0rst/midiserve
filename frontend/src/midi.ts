export const PACKET_SIZE = 16;

export interface MidiPacket {
  timestamp: bigint;
  status:    number;
  data1:     number;
  data2:     number;
}

export function parsePacket(buf: ArrayBuffer): MidiPacket | null {
  if (buf.byteLength < PACKET_SIZE) return null;
  const dv = new DataView(buf);
  return {
    timestamp: dv.getBigUint64(0, true),
    status:    dv.getUint8(8),
    data1:     dv.getUint8(9),
    data2:     dv.getUint8(10),
  };
}
