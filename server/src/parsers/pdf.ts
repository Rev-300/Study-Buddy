// PDF: one block per page (pdf-parse v2 gives text per page directly).
import { PDFParse } from "pdf-parse";
import { HttpError } from "../errors.js";
import type { ParsedBlock } from "../types.js";
import { tidy } from "./decode.js";

export async function parsePdf(buffer: Buffer): Promise<ParsedBlock[]> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.pages
      .map((p) => ({ text: tidy(p.text), location: { kind: "page" as const, value: String(p.num) } }))
      .filter((b) => b.text);
  } catch (err) {
    const msg = (err as Error).message ?? "";
    if (/password/i.test(msg)) throw new HttpError(400, "This PDF is password-protected. Remove the password and upload it again.");
    throw new HttpError(400, "This PDF couldn't be read. It may be damaged.");
  } finally {
    await parser.destroy().catch(() => {});
  }
}
