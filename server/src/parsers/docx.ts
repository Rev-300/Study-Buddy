// DOCX: convert to HTML (keeps headings, unlike extractRawText), then split on <h1>–<h3>.
import mammoth from "mammoth";
import { HttpError } from "../errors.js";
import type { ParsedBlock } from "../types.js";
import { decodeEntities, tidy } from "./decode.js";
import { openSafeZip } from "./zip-guard.js";

// Documents with no headings are cut into parts of this many paragraphs.
const PARAS_PER_PART = 15;

export async function parseDocx(buffer: Buffer): Promise<ParsedBlock[]> {
  const unreadable = "This Word file couldn't be read. It may be damaged, or an old .doc file (save it as .docx).";
  await openSafeZip(buffer, unreadable); // size check before mammoth unpacks it
  let html: string;
  try {
    // Images are skipped (never unpacked): only text is used.
    const skipImages = mammoth.images.imgElement(async () => ({ src: "" }));
    html = (await mammoth.convertToHtml({ buffer }, { convertImage: skipImages })).value;
  } catch {
    throw new HttpError(400, unreadable);
  }
  const parts = html.split(/(<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>)/i);
  const hasHeadings = parts.length > 1;
  if (!hasHeadings) return byParagraphs(html);

  const blocks: ParsedBlock[] = [];
  let title = "Start"; // text before the first heading
  for (const part of parts) {
    const heading = /^<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>$/i.exec(part);
    if (heading) {
      title = toText(heading[1]).replace(/\s+/g, " ").slice(0, 80) || title;
      continue;
    }
    const text = toText(part);
    if (text) blocks.push({ text: title === "Start" ? text : `${title}\n${text}`, location: { kind: "section", value: title } });
  }
  return blocks;
}

function byParagraphs(html: string): ParsedBlock[] {
  const paras = html.split(/<\/p>|<\/li>|<br\s*\/?>/i).map(toText).filter(Boolean);
  const blocks: ParsedBlock[] = [];
  for (let i = 0; i < paras.length; i += PARAS_PER_PART) {
    const part = i / PARAS_PER_PART + 1;
    blocks.push({ text: paras.slice(i, i + PARAS_PER_PART).join("\n\n"), location: { kind: "section", value: `part ${part}` } });
  }
  return blocks;
}

/** HTML fragment → plain text with paragraph breaks. */
function toText(html: string): string {
  return tidy(
    decodeEntities(
      html
        .replace(/<\/(p|li|tr|h[1-6]|table)>|<br\s*\/?>/gi, "\n")
        .replace(/<\/t[dh]>/gi, " | ")
        .replace(/<li[^>]*>/gi, "• ")
        .replace(/<[^>]+>/g, ""),
    ),
  );
}
