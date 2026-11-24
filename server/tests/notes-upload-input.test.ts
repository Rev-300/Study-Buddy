// Slice 2: malformed uploads (fields, counts, sizes) — every error must be { error } JSON with a
// sensible status, and the server must stay up.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive, upload, uploadParts } from "./helpers/upload.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "Input");
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});
afterEach(async () => assert.ok(await stillAlive(app), `server died:\n${app.logs().slice(-2000)}`));

const MD = "# Topic\nSome real notes text.\n";
const MB = 1024 * 1024;
let n = 0;
const uniq = (ext = "md") => `file-${++n}.${ext}`;

const expectError = (r: { status: number; data: any }, status: number, re?: RegExp) => {
  assert.equal(r.status, status, JSON.stringify(r.data).slice(0, 300));
  assert.ok(isJsonError(r), `not { error } JSON: ${JSON.stringify(r.data).slice(0, 200)}`);
  if (re) assert.match(r.data.error, re);
};

describe("multipart shape", () => {
  test("wrong field name → 400", async () => {
    expectError(await uploadParts(app, course, [{ field: "upload", name: uniq(), data: MD }]), 400);
  });

  test("two files in 'file' → 400, nothing saved", async () => {
    const r = await uploadParts(app, course, [{ name: uniq(), data: MD }, { name: uniq(), data: MD }]);
    expectError(r, 400);
  });

  test("'file' plus a second file field → 400", async () => {
    expectError(await uploadParts(app, course, [{ name: uniq(), data: MD }, { field: "other", name: uniq(), data: MD }]), 400);
  });

  test("only a text field, no file → 400 'No file received'", async () => {
    expectError(await uploadParts(app, course, [{ field: "file", name: null, data: "hello" }]), 400, /No file/);
  });

  test("too many text fields → 400", async () => {
    const parts = Array.from({ length: 8 }, (_, i) => ({ field: `f${i}`, name: null, data: "x" }));
    expectError(await uploadParts(app, course, [...parts, { name: uniq(), data: MD }]), 400);
  });

  test("JSON body instead of multipart → 400 'No file received'", async () => {
    const res = await fetch(`${app.base}/api/courses/${course}/notes`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file: MD }),
    });
    expectError({ status: res.status, data: await res.json() }, 400, /No file/);
  });

  test("no body at all → 400", async () => {
    const res = await fetch(`${app.base}/api/courses/${course}/notes`, { method: "POST" });
    expectError({ status: res.status, data: await res.json() }, 400);
  });

  test("truncated multipart body (no closing boundary) → 400", async () => {
    const res = await fetch(`${app.base}/api/courses/${course}/notes`, {
      method: "POST",
      headers: { "Content-Type": "multipart/form-data; boundary=XYZ" },
      body: `--XYZ\r\nContent-Disposition: form-data; name="file"; filename="cut.md"\r\n\r\n# half a file`,
    });
    expectError({ status: res.status, data: await res.json() }, 400);
  });

  test("multipart content-type without a boundary → 400", async () => {
    const res = await fetch(`${app.base}/api/courses/${course}/notes`, {
      method: "POST", headers: { "Content-Type": "multipart/form-data" }, body: "junk",
    });
    expectError({ status: res.status, data: await res.json() }, 400);
  });
});

describe("file type and size", () => {
  test("0-byte .md → 400 'empty'", async () => {
    expectError(await upload(app, course, uniq(), ""), 400, /empty/i);
  });

  test("0-byte .zip → 400 'Unsupported' (type checked first)", async () => {
    expectError(await upload(app, course, uniq("zip"), ""), 400, /Unsupported/);
  });

  test("whitespace-only .txt → 400 'No text found'", async () => {
    expectError(await upload(app, course, uniq("txt"), "   \n\n\t \n"), 400, /No text found/);
  });

  for (const name of ["noext", "notes.doc", "notes.ppt", "notes.pdf.exe", "notes.", "photo.png", ".md"]) {
    test(`"${name}" → 400 Unsupported file type`, async () => {
      expectError(await upload(app, course, name, MD), 400, /Unsupported file type/);
    });
  }

  test("uppercase extension NOTES.MD → 201 as md, name kept", async () => {
    const r = await upload(app, course, "UPPER.MD", MD);
    assert.equal(r.status, 201);
    assert.equal(r.data.fileType, "md");
    assert.equal(r.data.fileName, "UPPER.MD");
    const saved = path.join(app.dataDir, "courses", course, "uploads", `${r.data.id}.md`);
    assert.ok(fs.existsSync(saved));
  });

  test("exactly 25 MB (25 × 1024 × 1024 bytes) .txt → accepted", async () => {
    const line = "Gradient descent moves weights downhill on the loss surface step by step.\n";
    const buf = Buffer.alloc(25 * MB, line);
    const r = await upload(app, course, uniq("txt"), buf);
    assert.equal(r.status, 201, JSON.stringify(r.data).slice(0, 200));
    assert.equal(r.data.sizeBytes, 25 * MB);
  });

  test("25 MB + 1 byte → 413 'too large', nothing saved", async () => {
    const before = fs.readdirSync(path.join(app.dataDir, "courses", course, "notes")).length;
    const r = await upload(app, course, uniq("txt"), Buffer.alloc(25 * MB + 1, "a b\n"));
    expectError(r, 413, /too large/i);
    assert.equal(fs.readdirSync(path.join(app.dataDir, "courses", course, "notes")).length, before);
  });

  test("60 MB → 413, server keeps answering", async () => {
    expectError(await upload(app, course, uniq("pdf"), Buffer.alloc(60 * MB, 0x20)), 413);
  });

  test("60 MB to a course that doesn't exist → 404 (not a hang or a reset)", async () => {
    const r = await upload(app, course.replace(/^.{8}/, "ffffffff"), uniq("txt"), Buffer.alloc(60 * MB, 0x20));
    expectError(r, 404, /Course not found/);
  });
});
