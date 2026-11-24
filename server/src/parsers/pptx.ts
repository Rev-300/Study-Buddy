// PPTX: one block per slide, numbered in the order the deck shows them.
import JSZip from "jszip";
import { HttpError } from "../errors.js";
import type { ParsedBlock } from "../types.js";
import { decodeEntities, tidy } from "./decode.js";

const SLIDE_FILE = /^ppt\/slides\/slide(\d+)\.xml$/;

export async function parsePptx(buffer: Buffer): Promise<ParsedBlock[]> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new HttpError(400, "This PowerPoint file couldn't be read. It may be damaged, or an old .ppt file (save it as .pptx).");
  }
  const files = await slideOrder(zip);
  if (!files.length) throw new HttpError(400, "This file has no slides. Is it really a PowerPoint (.pptx) file?");

  const blocks: ParsedBlock[] = [];
  for (const [i, file] of files.entries()) {
    const xml = await zip.file(file)!.async("string");
    const text = slideText(xml);
    if (text) blocks.push({ text, location: { kind: "slide", value: String(i + 1) } });
  }
  return blocks;
}

/**
 * Slide files in presentation order. The real order is in ppt/presentation.xml; the file
 * names (slide1, slide2, …) are only a fallback, sorted by NUMBER so slide10 comes after slide2.
 */
async function slideOrder(zip: JSZip): Promise<string[]> {
  const byNumber = Object.keys(zip.files)
    .filter((f) => SLIDE_FILE.test(f))
    .sort((a, b) => Number(SLIDE_FILE.exec(a)![1]) - Number(SLIDE_FILE.exec(b)![1]));
  try {
    const pres = await zip.file("ppt/presentation.xml")?.async("string");
    const rels = await zip.file("ppt/_rels/presentation.xml.rels")?.async("string");
    if (!pres || !rels) return byNumber;
    const targets = new Map<string, string>();
    for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
      const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
      if (id && target) targets.set(id, "ppt/" + target.replace(/^\/?(ppt\/)?/, ""));
    }
    const ordered = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
      .map((m) => targets.get(m[1]))
      .filter((f): f is string => !!f && SLIDE_FILE.test(f) && !!zip.file(f));
    return ordered.length ? ordered : byNumber;
  } catch {
    return byNumber;
  }
}

/** Text of one slide: each <a:p> paragraph on its own line, runs (<a:t>) joined. */
function slideText(xml: string): string {
  const paras = xml.split(/<\/a:p>/).map((p) =>
    [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeEntities(m[1])).join(""),
  );
  return tidy(paras.join("\n"));
}
