import { deflateRawSync, inflateRawSync } from 'node:zlib';

/**
 * Minimal, dependency-free ZIP writer/reader.
 *
 * The repo has no zip library and the sandbox `zip` binary is not guaranteed on user machines, so the
 * generator ships its own. Only the features we need: deflate or store, UTF-8 names, data descriptors
 * omitted (sizes are known up front), no ZIP64 (the package is far below 4 GiB).
 */

export interface ZipEntry {
  /** Path inside the archive, forward slashes, no leading slash. */
  path: string;
  data: Buffer;
  /** Store instead of deflate (useful for already-compressed data). */
  store?: boolean;
}

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

export function crc32(buffer: Buffer): number {
  let crc = -1;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ buffer[index]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const time = ((date.getHours() & 0x1f) << 11) | ((date.getMinutes() & 0x3f) << 5) | ((date.getSeconds() / 2) & 0x1f);
  const day = (((date.getFullYear() - 1980) & 0x7f) << 9) | (((date.getMonth() + 1) & 0x0f) << 5) | (date.getDate() & 0x1f);
  return { time, date: day };
}

export interface WrittenZip {
  buffer: Buffer;
  entries: Array<{ path: string; compressed: number; uncompressed: number; method: 'store' | 'deflate'; crc: number }>;
}

export function writeZip(entries: ZipEntry[], now: Date = new Date()): WrittenZip {
  const stamp = dosDateTime(now);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  const report: WrittenZip['entries'] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const crc = crc32(entry.data);
    const stored = entry.store === true || entry.data.length === 0;
    const payload = stored ? entry.data : deflateRawSync(entry.data, { level: 9 });
    const method = stored ? 0 : 8;
    if (payload.length >= entry.data.length && !stored) {
      // Deflate made it bigger: store instead.
      localParts.push(localHeader(name, crc, entry.data.length, entry.data.length, 0, stamp));
      localParts.push(entry.data);
      centralParts.push(centralHeader(name, crc, entry.data.length, entry.data.length, 0, offset, stamp));
      report.push({ path: entry.path, compressed: entry.data.length, uncompressed: entry.data.length, method: 'store', crc });
      offset += 30 + name.length + entry.data.length;
      continue;
    }
    localParts.push(localHeader(name, crc, payload.length, entry.data.length, method, stamp));
    localParts.push(payload);
    centralParts.push(centralHeader(name, crc, payload.length, entry.data.length, method, offset, stamp));
    report.push({
      path: entry.path,
      compressed: payload.length,
      uncompressed: entry.data.length,
      method: method === 0 ? 'store' : 'deflate',
      crc,
    });
    offset += 30 + name.length + payload.length;
  }

  const central = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(report.length, 8);
  end.writeUInt16LE(report.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return { buffer: Buffer.concat([...localParts, central, end]), entries: report };
}

function localHeader(
  name: Buffer,
  crc: number,
  compressed: number,
  uncompressed: number,
  method: number,
  stamp: { time: number; date: number }
): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0x0800, 6); // UTF-8 names
  header.writeUInt16LE(method, 8);
  header.writeUInt16LE(stamp.time, 10);
  header.writeUInt16LE(stamp.date, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(compressed, 18);
  header.writeUInt32LE(uncompressed, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(0, 28);
  return Buffer.concat([header, name]);
}

function centralHeader(
  name: Buffer,
  crc: number,
  compressed: number,
  uncompressed: number,
  method: number,
  offset: number,
  stamp: { time: number; date: number }
): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(20, 6);
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(method, 10);
  header.writeUInt16LE(stamp.time, 12);
  header.writeUInt16LE(stamp.date, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(compressed, 20);
  header.writeUInt32LE(uncompressed, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt16LE(0, 30);
  header.writeUInt16LE(0, 32);
  header.writeUInt16LE(0, 34);
  header.writeUInt16LE(0, 36);
  header.writeUInt32LE(0, 38);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, name]);
}

export interface ReadZipEntry {
  path: string;
  crc: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  data: Buffer;
}

/** Read back a zip produced by {@link writeZip} (also handles ordinary archives). */
export function readZip(buffer: Buffer): ReadZipEntry[] {
  const endIndex = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (endIndex < 0) throw new Error('not a zip archive (no end-of-central-directory record)');
  const count = buffer.readUInt16LE(endIndex + 10);
  let pointer = buffer.readUInt32LE(endIndex + 16);
  const entries: ReadZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(pointer) !== 0x02014b50) throw new Error('corrupt central directory');
    const method = buffer.readUInt16LE(pointer + 10);
    const crc = buffer.readUInt32LE(pointer + 16);
    const compressedSize = buffer.readUInt32LE(pointer + 20);
    const uncompressedSize = buffer.readUInt32LE(pointer + 24);
    const nameLength = buffer.readUInt16LE(pointer + 28);
    const extraLength = buffer.readUInt16LE(pointer + 30);
    const commentLength = buffer.readUInt16LE(pointer + 32);
    const localOffset = buffer.readUInt32LE(pointer + 42);
    const path = buffer.slice(pointer + 46, pointer + 46 + nameLength).toString('utf8');
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const raw = buffer.slice(dataStart, dataStart + compressedSize);
    const data = method === 0 ? raw : inflateRawSync(raw);
    if (data.length !== uncompressedSize) throw new Error(`size mismatch for ${path}`);
    if (crc32(data) !== crc) throw new Error(`crc mismatch for ${path}`);
    entries.push({ path, crc, method, compressedSize, uncompressedSize, data });
    pointer += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
