// TXT / MD: split on markdown headings (# … ######) into sections, else into 40-line blocks.
import type { ParsedBlock } from "../types.js";
import { tidy } from "./decode.js";
import { MAX_BLOCKS, tooManyPieces } from "./limits.js";

const BLOCK_LINES = 40;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;

export function parseText(buffer: Buffer): ParsedBlock[] {
  const text = decodeTextFile(buffer).replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const hasHeadings = headingFlags(lines).some(Boolean);
  return hasHeadings ? bySections(lines) : byLineBlocks(lines);
}

function bySections(lines: string[]): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  let title: string | null = null;
  let body: string[] = [];
  let start = 1;
  const push = () => {
    const t = tidy(body.join("\n"));
    if (!t && !title) return;
    if (blocks.length >= MAX_BLOCKS) throw tooManyPieces();
    blocks.push({
      // A heading with no body (e.g. an outline) still keeps its own text.
      text: title ? (t ? `${title}\n${t}` : title) : t,
      // Text before the first heading has no section name, so cite its line range.
      location: title ? { kind: "section", value: title } : { kind: "lines", value: `${start}-${start + body.length - 1}` },
    });
  };
  const flags = headingFlags(lines);
  lines.forEach((line, i) => {
    const m = flags[i] ? HEADING.exec(line) : null;
    if (m) {
      push();
      title = m[1].replace(/[*_`]/g, "").trim().slice(0, 80);
      body = [];
      start = i + 2;
    } else {
      body.push(line);
    }
  });
  push();
  return blocks;
}

function byLineBlocks(lines: string[]): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  for (let i = 0; i < lines.length; i += BLOCK_LINES) {
    const slice = lines.slice(i, i + BLOCK_LINES);
    const t = tidy(slice.join("\n"));
    if (t) blocks.push({ text: t, location: { kind: "lines", value: `${i + 1}-${i + slice.length}` } });
  }
  return blocks;
}

/** Which lines are real headings ("# comment" inside a ``` code fence is not). */
function headingFlags(lines: string[]): boolean[] {
  let inFence = false;
  return lines.map((l) => {
    if (/^\s*(```|~~~)/.test(l)) {
      inFence = !inFence;
      return false;
    }
    return !inFence && HEADING.test(l);
  });
}

/** UTF-8 by default; UTF-16 when there is a BOM or the bytes look like UTF-16 (Notepad's "Unicode"). */
function decodeTextFile(buffer: Buffer): string {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.subarray(2).toString("utf16le");
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return swapBytes(buffer.subarray(2)).toString("utf16le");
  if (buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) return buffer.subarray(3).toString("utf8");
  // No BOM: many zero bytes in odd (little-endian) or even (big-endian) positions means UTF-16.
  const sample = buffer.subarray(0, 4096);
  let odd = 0;
  let even = 0;
  for (let i = 0; i < sample.length; i++) if (sample[i] === 0) i % 2 ? odd++ : even++;
  const half = sample.length / 2;
  if (half >= 2 && odd > half * 0.3 && even === 0) return buffer.toString("utf16le");
  if (half >= 2 && even > half * 0.3 && odd === 0) return swapBytes(buffer).toString("utf16le");
  return buffer.toString("utf8");
}

function swapBytes(b: Buffer): Buffer {
  return Buffer.from(b.subarray(0, b.length - (b.length % 2))).swap16();
}
