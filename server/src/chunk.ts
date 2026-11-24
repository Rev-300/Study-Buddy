// Splits parsed blocks into ~1,000-character chunks for search. A chunk never spans two
// locations (pages, slides, sections), so every citation stays exact.
import { newId } from "./storage.js";
import type { Chunk, ParsedBlock } from "./types.js";

export const CHUNK_SIZE = 1000;
export const OVERLAP = 150;

export function chunkBlocks(noteId: string, fileName: string, blocks: ParsedBlock[]): Chunk[] {
  const chunks: Chunk[] = [];
  for (const block of blocks) {
    for (const text of splitText(block.text)) {
      chunks.push({ id: newId(), noteId, fileName, location: block.location, text });
    }
  }
  return chunks;
}

/** Splits one block's text into pieces of at most CHUNK_SIZE chars, overlapping by ~OVERLAP. */
export function splitText(raw: string): string[] {
  const text = raw.trim();
  if (!text) return [];
  if (text.length <= CHUNK_SIZE) return [text];

  const out: string[] = [];
  let current = "";
  for (const piece of pieces(text)) {
    if (current && current.length + piece.length > CHUNK_SIZE) {
      out.push(current.trim());
      current = tail(current, OVERLAP);
    }
    current += piece;
  }
  // Always holds new text here: every reset above is followed by adding a piece.
  if (current.trim()) out.push(current.trim());
  return out;
}

/** Breaks text into sentence/paragraph pieces, each no longer than CHUNK_SIZE - OVERLAP. */
function pieces(text: string): string[] {
  const max = CHUNK_SIZE - OVERLAP;
  // "*" (not "+") so text that starts with punctuation (".NET", "...and", a lone "?") is kept.
  const parts = (text.match(/[^.!?\n]*(?:[.!?]+["')\]]*|\n+|$)\s*/g) ?? [text]).filter(Boolean);
  const result: string[] = [];
  for (const part of parts) {
    if (part.length <= max) {
      result.push(part);
      continue;
    }
    // A very long sentence: split on spaces, or hard-cut if there are none.
    let rest = part;
    while (rest.length > max) {
      let cut = rest.lastIndexOf(" ", max);
      if (cut < max / 2) cut = max;
      result.push(rest.slice(0, cut + (rest[cut] === " " ? 1 : 0)));
      rest = rest.slice(cut + (rest[cut] === " " ? 1 : 0));
    }
    if (rest) result.push(rest);
  }
  return result;
}

/** The last ~n characters, starting at a word boundary. */
function tail(s: string, n: number): string {
  if (s.length <= n) return s;
  const t = s.slice(-n);
  const space = t.indexOf(" ");
  return space > 0 && space < n / 2 ? t.slice(space + 1) : t;
}
