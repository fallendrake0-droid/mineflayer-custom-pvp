import { gunzipSync } from 'node:zlib';
import { parseUncompressed } from 'prismarine-nbt';

export interface NbtNode {
  type: string;
  value: unknown;
}

/** Parse a gzipped big-endian NBT file (level.dat). Returns null when the data is not NBT. */
export function parseNbtSafe(buffer: Buffer): NbtNode | null {
  let raw: Buffer;
  try {
    raw = gunzipSync(buffer);
  } catch {
    raw = buffer;
  }
  try {
    return parseUncompressed(raw, 'big') as unknown as NbtNode;
  } catch {
    return null;
  }
}
