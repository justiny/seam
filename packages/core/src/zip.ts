// A small zip reader, for the scan bundle GitHub serves as a workflow artifact. It reads
// stored and deflated entries, which is all GitHub writes. The bytes are untrusted, so
// every size is checked before anything is read or inflated.

import { inflateRawSync } from "node:zlib";

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** No file Seam reads from an archive is larger than this. */
const MAX_ENTRY_BYTES = 8 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  /** Reads the file's bytes. Throws when the entry is damaged or too large. */
  read(): Buffer;
}

/** The files in a zip archive, by name. Throws when the bytes are not a zip Seam can read. */
export function zipEntries(bytes: Buffer): ZipEntry[] {
  // The end record is the last thing in the file, after an optional comment.
  let end = -1;
  for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 22 - 0xffff); at -= 1) {
    if (bytes.readUInt32LE(at) === END) {
      end = at;
      break;
    }
  }
  if (end === -1) throw new Error("not a zip archive");
  const count = bytes.readUInt16LE(end + 10);
  let at = bytes.readUInt32LE(end + 16);

  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== CENTRAL) {
      throw new Error("damaged zip directory");
    }
    const method = bytes.readUInt16LE(at + 10);
    const packed = bytes.readUInt32LE(at + 20);
    const size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const local = bytes.readUInt32LE(at + 42);
    const name = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);

    entries.push({
      name,
      read() {
        if (size > MAX_ENTRY_BYTES || packed > MAX_ENTRY_BYTES) {
          throw new Error(`${name} is too large to read`);
        }
        if (local + 30 > bytes.length || bytes.readUInt32LE(local) !== LOCAL) {
          throw new Error(`${name} is damaged`);
        }
        const start = local + 30 + bytes.readUInt16LE(local + 26) + bytes.readUInt16LE(local + 28);
        if (start + packed > bytes.length) throw new Error(`${name} is damaged`);
        const data = bytes.subarray(start, start + packed);
        if (method === 0) return Buffer.from(data);
        if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_ENTRY_BYTES });
        throw new Error(`${name} uses a compression Seam does not read`);
      },
    });
  }
  return entries;
}
