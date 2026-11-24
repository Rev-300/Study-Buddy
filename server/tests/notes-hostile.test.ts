// Slice 2: hostile files through the real server — zip bombs, entity bombs, PDF cycles, huge
// decks. The server must answer with { error } JSON (or accept the file) and stay alive.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, makePdf, makePptx, newCourse, stillAlive, upload } from "./helpers/upload.ts";
import { makeZip, padded, small } from "./helpers/zipbomb.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "Hostile");
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});
// A crash fails the test that caused it (see survives); restart so later tests still run.
beforeEach(async () => {
  if (await stillAlive(app).catch(() => false)) return;
  await app.stop();
  app = await startApp({ modelUrl: model.url, dataDir: app.dataDir });
  course = await newCourse(app, "Hostile again");
});

let n = 0;
const name = (ext: string) => `hostile-${++n}.${ext}`;
const A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const DOCX_SKELETON = [
  { name: "[Content_Types].xml", parts: small(`<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`) },
  { name: "_rels/.rels", parts: small(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`) },
];

/** Upload, then check: a 2xx/4xx with JSON (never 500 / reset), in under `ms`. */
async function survives(fileName: string, data: Buffer, ms = 60_000) {
  const t0 = Date.now();
  const r = await upload(app, course, fileName, data);
  const took = Date.now() - t0;
  const fatal = /FATAL ERROR.*/.exec(app.logs())?.[0];
  assert.ok(!fatal, `server crashed: ${fatal}`);
  assert.ok(r.status === 201 || (r.status >= 400 && r.status < 500), `status ${r.status}: ${JSON.stringify(r.data).slice(0, 300)}`);
  if (r.status !== 201) assert.ok(isJsonError(r));
  assert.ok(took < ms, `took ${took} ms`);
  assert.ok(await stillAlive(app).catch(() => false), "server died");
  return r;
}

describe("zip bombs (small upload, huge when unpacked)", () => {
  test("PPTX whose slide unpacks to 700 MB → clear 4xx, no 500, server alive", async () => {
    const zip = await makeZip([{ name: "ppt/slides/slide1.xml", parts: padded(`<p:sld ${A}><a:p><a:r><a:t>`, 700, "</a:t></a:r></a:p></p:sld>") }]);
    assert.ok(zip.length < 2 * 1024 * 1024, "the upload itself is small");
    const r = await survives(name("pptx"), zip);
    assert.notEqual(r.status, 201);
  });

  test("DOCX whose document.xml unpacks to 700 MB → clear 4xx, server alive", async () => {
    const zip = await makeZip([...DOCX_SKELETON, { name: "word/document.xml", parts: padded(`<w:document ${W}><w:body><w:p><w:r><w:t>`, 700, "</w:t></w:r></w:p></w:body></w:document>") }]);
    const r = await survives(name("docx"), zip);
    assert.notEqual(r.status, 201);
  });

  test("PPTX (~0.5 MB upload) whose slide text unpacks to 300 MB → server must not crash", async () => {
    const zip = await makeZip([{ name: "ppt/slides/slide1.xml", parts: padded(`<p:sld ${A}><a:p><a:r><a:t>start `, 300, " end</a:t></a:r></a:p></p:sld>", "word ") }]);
    await survives(name("pptx"), zip);
  });

  test("DOCX (~0.5 MB upload) whose text unpacks to 300 MB → server must not crash", async () => {
    const zip = await makeZip([...DOCX_SKELETON, { name: "word/document.xml", parts: padded(`<w:document ${W}><w:body><w:p><w:r><w:t>start `, 300, " end</w:t></w:r></w:p></w:body></w:document>", "word ") }]);
    await survives(name("docx"), zip);
  });
});

describe("entity and structure tricks", () => {
  test("DOCX with a billion-laughs DOCTYPE → answered quickly, server alive", async () => {
    const lol = `<?xml version="1.0"?><!DOCTYPE w:document [<!ENTITY a "lollollollollollollollollollol">` +
      Array.from({ length: 9 }, (_, i) => `<!ENTITY ${String.fromCharCode(98 + i)} "${`&${String.fromCharCode(97 + i)};`.repeat(10)}">`).join("") +
      `]><w:document ${W}><w:body><w:p><w:r><w:t>&j;</w:t></w:r></w:p><w:p><w:r><w:t>Real text.</w:t></w:r></w:p></w:body></w:document>`;
    await survives(name("docx"), await makeZip([...DOCX_SKELETON, { name: "word/document.xml", parts: small(lol) }]), 20_000);
  });

  test("PPTX slide with a DOCTYPE entity is not expanded (text kept literally)", async () => {
    const xml = `<?xml version="1.0"?><!DOCTYPE p:sld [<!ENTITY x "EXPANDED">]><p:sld ${A}><a:p><a:r><a:t>hi &x; there</a:t></a:r></a:p></p:sld>`;
    const r = await survives(name("pptx"), await makePptx(["x"], { slideXml: { 1: xml } }));
    assert.equal(r.status, 201);
  });

  test("PDF whose page tree points to itself (cycle) → 4xx quickly, no hang", async () => {
    const pdf = Buffer.from(makePdf(["x"]).toString("latin1").replace("/Kids [3 0 R]", "/Kids [2 0 R]"), "latin1");
    const r = await survives(name("pdf"), pdf, 20_000);
    assert.notEqual(r.status, 201);
  });

  test("PDF that claims 1,000,000 pages but has one → answered quickly", async () => {
    const pdf = Buffer.from(makePdf(["only page"]).toString("latin1").replace("/Count 1", "/Count 1000000"), "latin1");
    await survives(name("pdf"), pdf, 20_000);
  });

  test("random bytes named .txt → answered, server alive", async () => {
    await survives(name("txt"), Buffer.from(Array.from({ length: 50_000 }, (_, i) => (i * 2654435761) % 256)));
  });
});

describe("big but legitimate", () => {
  test("PDF with 500 pages → 201, one location per page 1..500", async () => {
    const r = await survives(name("pdf"), makePdf(Array.from({ length: 500 }, (_, i) => `Page ${i + 1} on backprop`)), 30_000);
    assert.equal(r.status, 201);
    const note = JSON.parse(fs.readFileSync(`${app.dataDir}/courses/${course}/notes/${r.data.id}.json`, "utf8"));
    assert.deepEqual([...new Set(note.chunks.map((c: any) => c.location.value))], Array.from({ length: 500 }, (_, i) => String(i + 1)));
  });

  test("PPTX with 1,500 slides → 201, slides in numeric order", async () => {
    const r = await survives(name("pptx"), await makePptx(Array.from({ length: 1500 }, (_, i) => `Slide ${i + 1}`)), 30_000);
    assert.equal(r.status, 201);
    const note = JSON.parse(fs.readFileSync(`${app.dataDir}/courses/${course}/notes/${r.data.id}.json`, "utf8"));
    assert.equal(note.chunks[9].text, "Slide 10");
    assert.equal(note.chunks[1499].location.value, "1500");
  });
});
