// TXT / MD: split on markdown headings (# … ######) into sections, else into 40-line blocks.
import type { ParsedBlock } from "../types.js";
import { tidy } from "./decode.js";

const BLOCK_LINES = 40;
const HEADING = /^#{1,6}\s+(.+?)\s*#*\s*$/;

export function parseText(buffer: Buffer): ParsedBlock[] {
  const text = buffer.toString("utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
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
    if (!t) return;
    blocks.push({
      text: title ? `${title}\n${t}` : t,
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
    if (/^s*(```|~~~)/.test(l)) {
      inFence = !inFence;
      return false;
    }
    return !inFence && HEADING.test(l);
  });
}
