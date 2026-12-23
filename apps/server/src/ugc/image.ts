import { crc32 } from "node:zlib";

/** Image formats players may upload for card art. */
export type ImageMime = "image/png" | "image/jpeg" | "image/webp";

export interface ImageInfo {
  mime: ImageMime;
  width: number;
  height: number;
}

/**
 * Reads the real type and size of an image from its bytes. The client's file name and Content-Type are
 * never trusted: a text file renamed to .png is not a PNG here. Returns null for anything else.
 * The file structure is checked to its end too (chunks, CRCs, end markers), so a cut-off upload with a
 * valid header is refused instead of being stored and served as a broken picture.
 */
export function readImageInfo(data: Buffer): ImageInfo | null {
  return readPng(data) ?? readJpeg(data) ?? readWebp(data);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPng(data: Buffer): ImageInfo | null {
  if (data.length < 33 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  if (data.toString("latin1", 12, 16) !== "IHDR") return null;
  // Walk every chunk: length, type, data, CRC. It must end exactly with IEND and carry image data.
  let offset = 8;
  let hasData = false;
  while (offset + 12 <= data.length) {
    const length = data.readUInt32BE(offset);
    const end = offset + 12 + length;
    if (end > data.length) return null;
    const type = data.toString("latin1", offset + 4, offset + 8);
    if (crc32(data.subarray(offset + 4, offset + 8 + length)) !== data.readUInt32BE(offset + 8 + length)) return null;
    if (type === "IDAT") hasData = true;
    if (type === "IEND") {
      if (end !== data.length || !hasData) return null;
      return { mime: "image/png", width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    }
    offset = end;
  }
  return null;
}

/** Start-of-frame markers carry the size: SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC). */
const isStartOfFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

function readJpeg(data: Buffer): ImageInfo | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 4 <= data.length) {
    if (data[offset] !== 0xff) return null;
    const marker = data[offset + 1] as number;
    if (marker === 0xff) {
      offset += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2; // markers without a length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // end of image or scan data before any frame
    const length = data.readUInt16BE(offset + 2);
    if (length < 2) return null;
    if (isStartOfFrame(marker)) {
      if (offset + 9 > data.length) return null;
      if (!hasJpegBody(data, offset + 2 + length)) return null;
      return { mime: "image/jpeg", height: data.readUInt16BE(offset + 5), width: data.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

/** After the frame header: scan data must follow and the file must end with the end-of-image marker. */
function hasJpegBody(data: Buffer, from: number): boolean {
  let end = data.length;
  while (end > from && data[end - 1] === 0x00) end -= 1; // some encoders pad the tail with zeros
  if (end - from < 4 || data[end - 2] !== 0xff || data[end - 1] !== 0xd9) return false;
  const scan = data.indexOf(Buffer.from([0xff, 0xda]), from);
  return scan !== -1 && scan < end - 2;
}

/** The RIFF container must be whole: its size field matches the file and chunks reach it exactly. */
function hasWebpBody(data: Buffer): boolean {
  const riffEnd = data.readUInt32LE(4) + 8;
  if (riffEnd > data.length || riffEnd < data.length - 1) return false;
  let offset = 12;
  let hasImage = false;
  while (offset + 8 <= riffEnd) {
    const type = data.toString("latin1", offset, offset + 4);
    const size = data.readUInt32LE(offset + 4);
    if (type === "VP8 " || type === "VP8L") hasImage = size > 0;
    offset += 8 + size + (size & 1);
  }
  return offset === riffEnd && hasImage;
}

function readWebp(data: Buffer): ImageInfo | null {
  if (data.length < 30 || data.toString("latin1", 0, 4) !== "RIFF" || data.toString("latin1", 8, 12) !== "WEBP") {
    return null;
  }
  if (!hasWebpBody(data)) return null;
  const chunk = data.toString("latin1", 12, 16);
  if (chunk === "VP8X") {
    return { mime: "image/webp", width: 1 + data.readUIntLE(24, 3), height: 1 + data.readUIntLE(27, 3) };
  }
  if (chunk === "VP8 ") {
    // Lossy: frame tag (3 bytes) + start code 9d 01 2a, then 14-bit width and height.
    if (data[23] !== 0x9d || data[24] !== 0x01 || data[25] !== 0x2a) return null;
    return { mime: "image/webp", width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === "VP8L") {
    if (data[20] !== 0x2f) return null;
    const bits = data.readUInt32LE(21);
    return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}
