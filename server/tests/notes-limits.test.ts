// Slice 2 re-review: the new size limits (zip guard, 30M-char cap) and the inputs that slip
// past them — legal-size files that explode into millions of tiny chunks.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive, upload } from "./helpers/upload.ts";
import { makeZip, padded, small } from "./helpers/zipbomb.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "Limits");
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});
// A crash fails the test that caused it; restart so later tests still run.
beforeEach(async () => {
  if (await stillAlive(app).catch(() => false)) return;
  await app.stop();
  app = await startApp({ modelUrl: model.url, dataDir: app.dataDir });
  course = await newCourse(app, "Limits again");
});

const MB = 1024 * 1024;
let n = 0;
const name = (ext: string) => `limits-${++n}.${ext}`;
const A = 'xmlns:a="a" xmlns:p="p"';

/** 201 or a JSON 4xx — never a 500, a reset or a crash. */
async function survives(fileName: string, data: Buffer | string) {
  const r = await upload(app, course, fileName, data);
  const fatal = /FATAL ERROR.*/.exec(app.logs())?.[0];
  assert.ok(!fatal, `server crashed: ${fatal}`);
  assert.ok(r.status === 201 || (r.status >= 400 && r.status < 500), `status ${r.status}: ${JSON.stringify(r.data).slice(0, 200)}`);
  if (r.status !== 201) assert.ok(isJsonError(r));
  assert.ok(await stillAlive(app).catch(() => false), "server died");
  return r;
}

describe("legal-size text files that make millions of tiny sections", () => {
  test("25 MB markdown of one-word headings ('# a' × 6.5M) → no crash", async () => {
    await survives(name("md"), Buffer.alloc(25 * MB - 16, "# a\n"));
  });

  test("25 MB markdown of tiny sections ('# a\\nb' × 4M) → no 500 'Invalid string length'", async () => {
    await survives(name("md"), Buffer.alloc(25 * MB - 16, "# a\nb\n"));
  });
});

describe("zip guard limits", () => {
  test("one slide XML just over 20 MB unpacked → 400 'unpacks to far more data'", async () => {
    const zip = await makeZip([{ name: "ppt/slides/slide1.xml", parts: padded(`<p:sld ${A}><a:p><a:r><a:t>`, 21, "</a:t></a:r></a:p></p:sld>", "word ") }]);
    const r = await survives(name("pptx"), zip);
    assert.equal(r.status, 400);
    assert.match(r.data.error, /unpacks to far more data/);
  });

  test("a 250 MB non-XML entry (fake image) → 400", async () => {
    const zip = await makeZip([
      { name: "ppt/slides/slide1.xml", parts: small(`<p:sld ${A}><a:p><a:r><a:t>hi</a:t></a:r></a:p></p:sld>`) },
      { name: "ppt/media/image1.png", parts: padded("", 250, "", "\0") },
    ]);
    assert.equal((await survives(name("pptx"), zip)).status, 400);
  });

  test("eleven 19 MB slides (209 MB total, each under the per-file limit) → 400", async () => {
    const zip = await makeZip(Array.from({ length: 11 }, (_, i) => ({
      name: `ppt/slides/slide${i + 1}.xml`, parts: padded(`<p:sld ${A}><a:p><a:r><a:t>`, 19, "</a:t></a:r></a:p></p:sld>", "word "),
    })));
    assert.equal((await survives(name("pptx"), zip)).status, 400);
  });

  test("nine 19 MB slides of text (under the zip limits, over 30M chars) → 400 'too much text'", async () => {
    const zip = await makeZip(Array.from({ length: 9 }, (_, i) => ({
      name: `ppt/slides/slide${i + 1}.xml`, parts: padded(`<p:sld ${A}><a:p><a:r><a:t>`, 19, "</a:t></a:r></a:p></p:sld>", "word "),
    })));
    const r = await survives(name("pptx"), zip);
    assert.equal(r.status, 400);
    assert.match(r.data.error, /too much text/);
  });
});

describe("text decoding (new UTF-16 support)", () => {
  const notes = "Lecture notes about neurons.\nSecond line.\n";
  const check = async (buf: Buffer) => {
    const r = await survives(name("txt"), buf);
    assert.equal(r.status, 201);
    const note = JSON.parse(fs.readFileSync(`${app.dataDir}/courses/${course}/notes/${r.data.id}.json`, "utf8"));
    const text = note.chunks.map((c: any) => c.text).join("\n");
    assert.match(text, /Lecture notes about neurons\./);
    assert.doesNotMatch(text, /\u0000/);
  };
  test("UTF-16LE with BOM", () => check(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(notes, "utf16le")])));
  test("UTF-16BE with BOM", () => check(Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(notes, "utf16le").swap16()])));
  test("UTF-16LE without BOM", () => check(Buffer.from(notes.repeat(3), "utf16le")));
  test("UTF-8 with a stray NUL byte stays UTF-8", async () => {
    const r = await survives(name("txt"), Buffer.concat([Buffer.from(notes.repeat(5)), Buffer.from([0])]));
    assert.equal(r.status, 201);
    const note = JSON.parse(fs.readFileSync(`${app.dataDir}/courses/${course}/notes/${r.data.id}.json`, "utf8"));
    assert.match(note.chunks[0].text, /Lecture notes about neurons\./);
  });
});
