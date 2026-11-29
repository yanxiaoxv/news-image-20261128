// news-image-20261128 — a one-image newspaper front page for Saturday 28 November 2026.
//
// The front page ("THE WORLD TODAY") is shipped beside this file as entry.png and this
// program copies it to /output/entry.png. Node 22, standard library only, no network.
//
// Run it outside the grader's container with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Before copying, the program checks the shipped picture against the contest limits
// (a whole PNG or JPEG, at most 1 MiB, at most 1024x1024 pixels) and verifies every PNG
// chunk's CRC, so a truncated or corrupt picture fails loudly instead of being copied.
// After copying it reads the output back and compares it byte for byte and by sha256
// with the shipped file, so a short or corrupted write fails the run too.

import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1_048_576;
const MAX_WIDTH = 1024;
const MAX_HEIGHT = 1024;

// ---- picture checks ----

/** Fail with a plain message when `bytes` breaks any contest limit for a picture file. */
function checkPicture(bytes: Buffer, name: string): void {
  const problems: string[] = [];
  if (bytes.length > MAX_BYTES) {
    problems.push(`${name} is ${bytes.length.toLocaleString('en-US')} bytes (max ${MAX_BYTES.toLocaleString('en-US')})`);
  }
  const kind = pictureKind(bytes);
  if (kind === null) {
    problems.push(`${name} is neither a PNG nor a JPEG (first bytes do not match either format)`);
  } else if (kind.format === 'png') {
    const bad = badPngChunks(bytes);
    if (bad.length > 0) problems.push(...bad.map((why) => `${name}: ${why}`));
    if (kind.width > MAX_WIDTH || kind.height > MAX_HEIGHT) {
      problems.push(`${name} is ${kind.width}x${kind.height} pixels (max ${MAX_WIDTH}x${MAX_HEIGHT})`);
    }
  } else if (kind.width > MAX_WIDTH || kind.height > MAX_HEIGHT) {
    problems.push(`${name} is ${kind.width}x${kind.height} pixels (max ${MAX_WIDTH}x${MAX_HEIGHT})`);
  }
  if (problems.length > 0) {
    throw new Error(`entry.png fails the gate (${problems.length} problem${problems.length === 1 ? '' : 's'}):\n` +
      problems.map((line) => `  - ${line}`).join('\n'));
  }
}

/** The picture's format and pixel size from its first bytes, or null when neither PNG nor JPEG. */
function pictureKind(b: Buffer): { format: 'png' | 'jpeg'; width: number; height: number } | null {
  const u16 = (at: number): number => (b[at]! << 8) | b[at + 1]!;
  const u32 = (at: number): number => ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
  const pngMagic = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 24 && pngMagic.every((v, i) => b[i] === v) && b.toString('ascii', 12, 16) === 'IHDR') {
    return { format: 'png', width: u32(16), height: u32(20) };
  }
  if (b.length < 3 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let at = 2;
  while (at + 9 <= b.length && b[at] === 0xff) {
    const marker = b[at + 1]!;
    if (marker === 0xff) at += 1;
    else if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { format: 'jpeg', width: u16(at + 7), height: u16(at + 5) };
    } else if (marker === 0xd9 || marker === 0xda) return null;
    else at += 2 + u16(at + 2);
  }
  return null;
}

/**
 * Every structural problem in a PNG's chunks: a chunk that runs past the end of the file,
 * a CRC that does not match its chunk, a missing IEND, or trailing bytes after IEND.
 * Returns an empty list when the file is a whole, well-formed PNG.
 */
function badPngChunks(b: Buffer): string[] {
  const problems: string[] = [];
  let at = 8;
  let sawIend = false;
  while (at + 12 <= b.length) {
    const length = b.readUInt32BE(at);
    const type = b.toString('ascii', at + 4, at + 8);
    if (at + 12 + length > b.length) {
      problems.push(`chunk ${type} at offset ${at} runs past the end of the file`);
      return problems;
    }
    const storedCrc = b.readUInt32BE(at + 8 + length);
    const actualCrc = crc32(b.subarray(at + 4, at + 8 + length));
    if (storedCrc !== actualCrc) problems.push(`chunk ${type} at offset ${at} has a bad CRC`);
    at += 12 + length;
    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }
  if (!sawIend) problems.push('no IEND chunk found: the PNG is truncated');
  else if (at !== b.length) problems.push(`${b.length - at} trailing bytes after the IEND chunk`);
  return problems;
}

// CRC-32 (IEEE 802.3) over a byte range; the table is built on first use so the
// check functions can be called before this point in the file.
let crcTable: Uint32Array | null = null;

function crc32(bytes: Buffer): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// ---- run ----

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(here, 'entry.png');
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const destPath = join(outDir, 'entry.png');

const shipped = readFileSync(sourcePath);
checkPicture(shipped, 'entry.png');

mkdirSync(outDir, { recursive: true });
copyFileSync(sourcePath, destPath);

const written = readFileSync(destPath);
if (!written.equals(shipped)) {
  throw new Error(`entry.png: output ${written.length} bytes differs from shipped ${shipped.length} bytes`);
}
const digest = createHash('sha256').update(written).digest('hex');
const size = pictureKind(written)!;
console.log(`entry.png: ${written.length} bytes, ${size.width}x${size.height} ${size.format}, sha256 ${digest}, written to ${destPath}`);

