// PDF: one block per page (pdf-parse v2 gives text per page directly).
import { PDFParse } from "pdf-parse";
import { HttpError } from "../errors.js";
import type { ParsedBlock } from "../types.js";
import { tidy } from "./decode.js";

// Reading text gets much slower with page count (2,000 pages ≈ 1 s, 20,000 ≈ 40 s) and blocks
// the whole server meanwhile, so very long PDFs are refused before any text is read.
export const MAX_PDF_PAGES = 2000;

export async function parsePdf(buffer: Buffer): Promise<ParsedBlock[]> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const { total } = await parser.getInfo();
    if (total > MAX_PDF_PAGES) {
      throw new HttpError(400, `This PDF has ${total.toLocaleString("en")} pages; the limit is ${MAX_PDF_PAGES.toLocaleString("en")}. Split it into smaller files.`);
    }
    const result = await parser.getText();
    return result.pages
      .map((p) => ({ text: tidy(p.text), location: { kind: "page" as const, value: String(p.num) } }))
      .filter((b) => b.text);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const msg = (err as Error).message ?? "";
    if (/password/i.test(msg)) throw new HttpError(400, "This PDF is password-protected. Remove the password and upload it again.");
    throw new HttpError(400, "This PDF couldn't be read. It may be damaged.");
  } finally {
    await parser.destroy().catch(() => {});
  }
}
