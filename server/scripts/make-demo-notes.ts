// Builds the demo course notes into server/data/sample/ (original text, safe to commit).
// Run: npx tsx scripts/make-demo-notes.ts   then, with the app running: npm run seed
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { howLlmsWork } from "./demo-notes/how-llms-work.js";
import { ragSlides } from "./demo-notes/rag-slides.js";
import { pdf, pptx } from "./lib/docs.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "data", "sample");
fs.mkdirSync(OUT, { recursive: true });

/** Wraps long lines so they fit across a PDF page (the simple builder doesn't wrap text). */
function wrap(page: string, width = 92): string {
  return page
    .split("\n")
    .flatMap((line) => {
      const out: string[] = [];
      let rest = line;
      while (rest.length > width) {
        const cut = rest.lastIndexOf(" ", width);
        out.push(rest.slice(0, cut > 0 ? cut : width));
        rest = rest.slice(cut > 0 ? cut + 1 : width);
      }
      out.push(rest);
      return out;
    })
    .join("\n");
}

const files: [string, Buffer | string][] = [
  ["demo-lecture1-how-llms-work.pdf", pdf(howLlmsWork.map((p) => wrap(p)))],
  ["demo-lecture2-rag.pptx", await pptx(ragSlides)],
  ["demo-lecture3-local-models.md", fs.readFileSync(path.join(here, "demo-notes", "local-models.md"), "utf8")],
];
for (const [name, data] of files) {
  fs.writeFileSync(path.join(OUT, name), data);
  console.log(`wrote ${name}`);
}
