// Slice 2 re-review 2: the new 100,000 block/chunk caps — exact boundary, and other formats that
// can turn a legal-size upload into a huge number of pieces (PDF pages, DOCX headings).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive, upload } from "./helpers/upload.ts";
import { makeZip, small } from "./helpers/zipbomb.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "Caps");
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});
beforeEach(async () => {
  if (await stillAlive(app).catch(() => false)) return;
  await app.stop();
  app = await startApp({ modelUrl: model.url, dataDir: app.dataDir });
  course = await newCourse(app, "Caps again");
});

let n = 0;
const name = (ext: string) => `caps-${++n}.${ext}`;

async function survives(fileName: string, data: Buffer | string, ms = 60_000) {
  const t0 = Date.now();
  const r = await upload(app, course, fileName, data);
  const took = Date.now() - t0;
  const fatal = /FATAL ERROR.*/.exec(app.logs())?.[0];
  assert.ok(!fatal, `server crashed: ${fatal}`);
  assert.ok(r.status === 201 || (r.status >= 400 && r.status < 500), `status ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`);
  if (r.status !== 201) assert.ok(isJsonError(r));
  assert.ok(took < ms, `took ${took} ms`);
  assert.ok(await stillAlive(app).catch(() => false), "server died");
  return r;
}

/** PDF with `count` pages that all share one content stream (≈110 bytes per page). */
function manyPagePdf(count: number): Buffer {
  const parts: string[] = [];
  const offsets: number[] = [];
  let out = "%PDF-1.4\n";
  const add = (body: string) => {
    offsets.push(out.length);
    out += `${offsets.length} 0 obj\n${body}\nendobj\n`;
  };
  const kids = Array.from({ length: count }, (_, i) => `${5 + i} 0 R`).join(" ");
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(`<< /Type /Pages /Kids [${kids}] /Count ${count} >>`);
  const stream = "BT /F1 12 Tf 72 720 Td (Shared page text) Tj ET";
  add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 0; i < count; i++) add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 3 0 R >>");
  const xref = out.length;
  parts.push(out, `xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`, offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join(""));
  parts.push(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.from(parts.join(""), "latin1");
}

describe("the 100,000 cap boundary", () => {
  const sections = (k: number) => Array.from({ length: k }, (_, i) => `# S${i}\nt`).join("\n");
  test("markdown with exactly 100,000 sections → 201", async () => {
    const r = await survives(name("md"), sections(100_000));
    assert.equal(r.status, 201, JSON.stringify(r.data).slice(0, 200));
  });
  test("markdown with 100,001 sections → 400 'too many tiny sections'", async () => {
    const r = await survives(name("md"), sections(100_001));
    assert.equal(r.status, 400);
    assert.match(r.data.error, /too many tiny sections/);
  });
  test("plain text that is exactly 25 MiB still fits under the chunk cap", async () => {
    const r = await survives(name("txt"), Buffer.alloc(25 * 1024 * 1024, "Gradient descent moves weights downhill step by step.\n"));
    assert.equal(r.status, 201, JSON.stringify(r.data).slice(0, 200));
  });
});

describe("other formats that make many pieces", () => {
  // pdf.js time grows with the square of the page count here: 10k pages ≈ 8 s, 20k ≈ 37 s,
  // 150k (still under 25 MB) ≈ half an hour. The 100,000-block cap only applies after parsing.
  test("PDF with 20,000 pages (3 MB upload) → JSON answer within 20 s", async () => {
    await survives(name("pdf"), manyPagePdf(20_000), 20_000);
  });

  test("while a 10,000-page PDF is parsed, other requests still answer within 2 s", async () => {
    const big = upload(app, course, name("pdf"), manyPagePdf(10_000));
    await new Promise((r) => setTimeout(r, 1000));
    const t0 = Date.now();
    const ping = await fetch(`${app.base}/api/courses`).then((r) => r.status, (e) => String(e.cause ?? e));
    const pingMs = Date.now() - t0;
    await big;
    assert.ok(ping === 200 && pingMs < 2000, `a simple GET got ${ping} after ${pingMs} ms behind the PDF`);
  });

  test("DOCX with 120,000 heading+paragraph pairs → JSON answer, no crash", async () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const pair = `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>H</w:t></w:r></w:p><w:p><w:r><w:t>b</w:t></w:r></w:p>`;
    const RELS = (x: string) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
    const zip = await makeZip([
      { name: "[Content_Types].xml", parts: small(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`) },
      { name: "_rels/.rels", parts: small(RELS(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>`)) },
      { name: "word/_rels/document.xml.rels", parts: small(RELS(`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`)) },
      { name: "word/styles.xml", parts: small(`<w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>`) },
      { name: "word/document.xml", parts: () => [Buffer.from(`<w:document ${W}><w:body>`), Buffer.from(pair.repeat(120_000)), Buffer.from("</w:body></w:document>")] },
    ]);
    await survives(name("docx"), zip, 120_000);
  });
});

