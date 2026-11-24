// Slice 2: parsers (TXT/MD/PDF/DOCX/PPTX) called directly. Locations, order, entities,
// wrong-content files and odd inputs.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { parseFile, fileTypeOf } from "../src/parsers/index.ts";
import { firstExtraObj, makeDocx, makePdf, makePptx, para } from "./helpers/upload.ts";

const FIX = path.join(import.meta.dirname, "fixtures");
const fixture = (name: string) => fs.readFileSync(path.join(FIX, name));
const parse = (name: string, data: Buffer | string) => parseFile(name, Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8"));
const locs = (blocks: { location: { kind: string; value: string } }[]) => blocks.map((b) => `${b.location.kind}:${b.location.value}`);
const rejects400 = (p: Promise<unknown>, re?: RegExp) =>
  assert.rejects(p, (e: any) => e.status === 400 && (!re || re.test(e.message)) && !!e.message);

describe("fixtures: kinds and locations (acceptance)", () => {
  test("PDF → one page block per text page, kind page, values 1..3", async () => {
    const { fileType, blocks } = await parse("lecture3.pdf", fixture("lecture3.pdf"));
    assert.equal(fileType, "pdf");
    assert.deepEqual(locs(blocks), ["page:1", "page:2", "page:3"]);
    assert.match(blocks[1].text, /learning rate/);
  });

  test("PPTX with 11 slides → kind slide, slide 2 before slide 10, entities decoded", async () => {
    const { blocks } = await parse("week2-slides.pptx", fixture("week2-slides.pptx"));
    assert.deepEqual(locs(blocks), Array.from({ length: 11 }, (_, i) => `slide:${i + 1}`));
    assert.match(blocks[1].text, /Slide file 2 title/);
    assert.match(blocks[9].text, /Slide file 10 title/);
    assert.match(blocks[0].text, /& <stuff>/);
  });

  test("PPTX shown in a different order than the file numbers uses the shown order", async () => {
    const { blocks } = await parse("reordered.pptx", fixture("reordered.pptx"));
    assert.deepEqual(blocks.map((b) => b.text), ["Shown first", "Shown second", "Shown third"]);
  });

  test("PPTX without presentation.xml falls back to numeric file order (slide10 after slide2)", async () => {
    const buf = await makePptx(Array.from({ length: 12 }, (_, i) => `file ${i + 1}`), { noPresentation: true });
    const { blocks } = await parse("deck.pptx", buf);
    assert.deepEqual(blocks.map((b) => b.text), Array.from({ length: 12 }, (_, i) => `file ${i + 1}`));
  });

  test("DOCX → kind section, split on headings", async () => {
    const { blocks } = await parse("notes.docx", fixture("notes.docx"));
    assert.ok(blocks.every((b) => b.location.kind === "section"));
    assert.deepEqual(blocks.map((b) => b.location.value), ["Start", "Perceptrons", "Activation functions"]);
    assert.match(blocks[1].text, /XOR & other/);
  });

  test("MD → kind section per heading; TXT without headings → 40-line blocks (kind lines)", async () => {
    const md = await parse("summary.md", fixture("summary.md"));
    assert.deepEqual(locs(md.blocks), ["section:Week 1", "section:Week 2"]);
    const txt = await parse("plain.txt", fixture("plain.txt"));
    assert.deepEqual(locs(txt.blocks), ["lines:1-40", "lines:41-80", "lines:81-85"]);
    assert.match(txt.blocks[2].text, /^Line 81 /);
  });

  test("scanned (image-only) PDF → no blocks, no throw", async () => {
    assert.deepEqual((await parse("scanned.pdf", fixture("scanned.pdf"))).blocks, []);
  });
});

describe("dispatcher", () => {
  test("extensions: case-insensitive, .markdown is md, others unsupported", () => {
    assert.equal(fileTypeOf("A.PDF"), "pdf");
    assert.equal(fileTypeOf("x.Markdown"), "md");
    assert.equal(fileTypeOf("noext"), null);
    assert.equal(fileTypeOf("x.pdf.exe"), null);
    assert.equal(fileTypeOf("x.doc"), null);
  });

  test(".zip → 400 'Unsupported file type' listing the allowed types", async () => {
    await rejects400(parse("archive.zip", fixture("archive.zip")), /Unsupported file type.*\.pdf.*\.pptx/);
  });
});

describe("wrong content behind a right extension → 400, never a crash or 500", () => {
  const cases: [string, () => Promise<Buffer> | Buffer][] = [
    ["broken.pdf", () => fixture("broken.pdf")],
    ["zip-renamed.pdf", () => fixture("archive.zip")],
    ["text-renamed.pdf", () => Buffer.from("hello, I am plain text")],
    ["random.pdf", () => Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256))],
    ["truncated.pdf", () => fixture("lecture3.pdf").subarray(0, 200)],
    ["pptx-renamed.docx", () => fixture("week2-slides.pptx")],
    ["text-renamed.docx", () => Buffer.from("not a zip")],
    ["docx-renamed.pptx", () => fixture("notes.docx")],
    ["text-renamed.pptx", () => Buffer.from("not a zip")],
    ["zip-without-slides.pptx", () => fixture("archive.zip")],
  ];
  for (const [name, make] of cases) {
    test(name, async () => rejects400(parse(name, await make())));
  }
});

describe("hostile and odd content", () => {
  test("password-protected PDF → 400 that mentions the password", async () => {
    const id = firstExtraObj(1);
    const hex = (n: number) => Buffer.alloc(32, n).toString("hex");
    const buf = makePdf(["secret"], {
      extraObjs: [`<< /Filter /Standard /V 1 /R 2 /O <${hex(1)}> /U <${hex(2)}> /P -4 >>`],
      extraTrailer: `/Encrypt ${id} 0 R /ID [<${hex(3).slice(0, 32)}> <${hex(3).slice(0, 32)}>] `,
    });
    await rejects400(parse("locked.pdf", buf), /password/i);
  });

  test("PDF with 400 pages → 400 page blocks in order, in reasonable time", async () => {
    const t0 = Date.now();
    const { blocks } = await parse("big.pdf", makePdf(Array.from({ length: 400 }, (_, i) => `Page ${i + 1} text`)));
    assert.equal(blocks.length, 400);
    assert.equal(blocks[399].location.value, "400");
    assert.equal(blocks[399].text, "Page 400 text");
    assert.ok(Date.now() - t0 < 20_000, `took ${Date.now() - t0} ms`);
  });

  test("PPTX entities: named, decimal, hex, double-escaped, and <a:t> with attributes", async () => {
    const A = 'xmlns:a="a"';
    const xml = `<p:sld ${A}><a:p><a:r><a:t xml:space="preserve">Q&amp;A &lt;b&gt; &#65;&#x42; &amp;lt; &quot;x&quot;</a:t></a:r></a:p></p:sld>`;
    const { blocks } = await parse("e.pptx", await makePptx(["x"], { slideXml: { 1: xml } }));
    assert.equal(blocks[0].text, 'Q&A <b> AB &lt; "x"');
  });

  test("DOCX heading with entities keeps them decoded in the section name", async () => {
    const buf = await makeDocx(para("Q&amp;A &lt;week 1&gt;", "Heading1") + para("Body text."));
    const { blocks } = await parse("h.docx", buf);
    assert.equal(blocks[0].location.value, "Q&A <week 1>");
  });

  test("DOCX with no headings → section blocks 'part N'", async () => {
    const buf = await makeDocx(Array.from({ length: 31 }, (_, i) => para(`Paragraph ${i + 1}.`)).join(""));
    const { blocks } = await parse("p.docx", buf);
    assert.deepEqual(locs(blocks), ["section:part 1", "section:part 2", "section:part 3"]);
  });

  test("markdown with only headings still keeps the heading text (it is an outline)", async () => {
    const { blocks } = await parse("outline.md", "# Week 1\n## Neurons\n## Weights\n# Week 2\n");
    assert.ok(blocks.length > 0, "all heading text was dropped");
    assert.match(blocks.map((b) => b.text).join("\n"), /Neurons/);
  });

  test("'# comment' inside an indented code fence is not a heading", async () => {
    // CommonMark allows a fence indented by up to 3 spaces; the lines inside are code.
    const md = "# Real\nIntro text.\n\n  ```bash\n# not a heading\nls -la\n  ```\nAfter code.\n";
    const { blocks } = await parse("code.md", md);
    assert.ok(!blocks.some((b) => b.location.value === "not a heading"), JSON.stringify(locs(blocks)));
  });

  test("text before the first heading cites its line range", async () => {
    const { blocks } = await parse("pre.md", "intro one\nintro two\n# Head\nbody\n");
    assert.deepEqual(locs(blocks), ["lines:1-2", "section:Head"]);
  });

  test("CRLF line endings and a UTF-8 BOM are handled", async () => {
    const { blocks } = await parse("w.md", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("# Title\r\nBody\r\n")]));
    assert.deepEqual(locs(blocks), ["section:Title"]);
    assert.equal(blocks[0].text, "Title\nBody");
  });

  test("UTF-16 text file (Notepad 'Unicode') is decoded, not stored as NUL-riddled junk", async () => {
    const buf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Lecture notes about neurons.\n", "utf16le")]);
    const r = await parse("u16.txt", buf).then((x) => x, (e) => e);
    if (r instanceof Error) return assert.equal((r as any).status, 400); // a clear 400 is also fine
    assert.ok(!r.blocks.some((b: any) => b.text.includes("\u0000")), "text contains NUL characters");
  });
});
