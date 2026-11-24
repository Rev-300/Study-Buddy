// Dev tool: shows what the parsers extract from files.
// Run: npx tsx scripts/check-parsers.ts [file or folder …]   (default: tests/fixtures)
import fs from "node:fs";
import path from "node:path";
import { chunkBlocks } from "../src/chunk.js";
import { parseFile } from "../src/parsers/index.js";

const args = process.argv.slice(2);
const targets = args.length ? args : [path.join(import.meta.dirname, "..", "tests", "fixtures")];
const files = targets.flatMap((t) => (fs.statSync(t).isDirectory() ? fs.readdirSync(t).map((f) => path.join(t, f)) : [t]));

for (const file of files) {
  const name = path.basename(file);
  try {
    const { fileType, blocks } = await parseFile(name, fs.readFileSync(file));
    const chunks = chunkBlocks("check", name, blocks);
    const chars = blocks.reduce((n, b) => n + b.text.length, 0);
    const locs = blocks.map((b) => `${b.location.kind} ${b.location.value}`);
    console.log(`${name}: ${fileType}, ${blocks.length} blocks, ${chunks.length} chunks, ${chars} chars`);
    console.log(`   locations: ${locs.slice(0, 12).join(" | ")}${locs.length > 12 ? " …" : ""}`);
    if (blocks[0]) console.log(`   first: ${JSON.stringify(blocks[0].text.slice(0, 90))}`);
  } catch (e) {
    console.log(`${name}: ERROR ${(e as { status?: number }).status ?? ""} ${(e as Error).message}`);
  }
}
