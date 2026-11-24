// Picks a parser by file extension. Unknown types → 400 with a clear message.
import path from "node:path";
import { HttpError } from "../errors.js";
import type { FileType, ParsedBlock } from "../types.js";
import { parseDocx } from "./docx.js";
import { parsePdf } from "./pdf.js";
import { parsePptx } from "./pptx.js";
import { MAX_BLOCKS, tooManyPieces } from "./limits.js";
import { parseText } from "./text.js";

const PARSERS: Record<FileType, (b: Buffer) => ParsedBlock[] | Promise<ParsedBlock[]>> = {
  pdf: parsePdf,
  txt: parseText,
  md: parseText,
  docx: parseDocx,
  pptx: parsePptx,
};

export const SUPPORTED = Object.keys(PARSERS) as FileType[];

export function fileTypeOf(fileName: string): FileType | null {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  if (ext === "markdown") return "md";
  return (SUPPORTED as string[]).includes(ext) ? (ext as FileType) : null;
}

export async function parseFile(fileName: string, buffer: Buffer): Promise<{ fileType: FileType; blocks: ParsedBlock[] }> {
  const fileType = fileTypeOf(fileName);
  if (!fileType) {
    throw new HttpError(400, `Unsupported file type. Upload one of: ${SUPPORTED.map((t) => "." + t).join(", ")}.`);
  }
  const blocks = await PARSERS[fileType](buffer);
  if (blocks.length > MAX_BLOCKS) throw tooManyPieces();
  return { fileType, blocks };
}
