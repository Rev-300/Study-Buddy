// Slice 2 acceptance checks over HTTP: upload each type, saved note JSON, list, delete,
// unsupported and scanned files, and notes staying inside their own course.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive, upload } from "./helpers/upload.ts";

const FIX = path.join(import.meta.dirname, "fixtures");
const fixture = (name: string) => fs.readFileSync(path.join(FIX, name));

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});

const noteJson = (courseId: string, noteId: string) =>
  JSON.parse(fs.readFileSync(path.join(app.dataDir, "courses", courseId, "notes", `${noteId}.json`), "utf8"));

describe("acceptance: upload one of each type", () => {
  const files: [string, string][] = [
    ["lecture3.pdf", "page"], ["week2-slides.pptx", "slide"], ["notes.docx", "section"], ["summary.md", "section"], ["plain.txt", "lines"],
  ];
  let course: string;
  before(async () => (course = await newCourse(app, "Acceptance")));

  for (const [name, kind] of files) {
    test(`${name} → 201, NoteMeta with charCount > 0, chunks kind "${kind}" saved`, async () => {
      const r = await upload(app, course, name, fixture(name));
      assert.equal(r.status, 201, JSON.stringify(r.data));
      const m = r.data;
      assert.equal(m.fileName, name);
      assert.equal(m.fileType, path.extname(name).slice(1));
      assert.equal(m.courseId, course);
      assert.equal(m.sizeBytes, fixture(name).length);
      assert.ok(m.charCount > 0);
      assert.ok(!Number.isNaN(Date.parse(m.uploadedAt)));
      assert.equal(m.chunks, undefined, "NoteMeta must not include chunks");

      const note = noteJson(course, m.id);
      assert.ok(note.chunks.length > 0);
      for (const c of note.chunks) {
        assert.equal(c.location.kind, kind);
        assert.equal(c.noteId, m.id);
        assert.equal(c.fileName, name);
        assert.ok(c.text.trim().length > 0 && c.text.length <= 1000);
      }
      const orig = path.join(app.dataDir, "courses", course, "uploads", `${m.id}.${m.fileType}`);
      assert.deepEqual(fs.readFileSync(orig), fixture(name), "original file saved byte-for-byte");
    });
  }

  test("saved PPTX note: slide 2 comes before slide 10", async () => {
    const list = (await api(app, "GET", `/api/courses/${course}/notes`)).data;
    const pptx = list.find((n: any) => n.fileType === "pptx");
    const values = noteJson(course, pptx.id).chunks.map((c: any) => Number(c.location.value));
    assert.ok(values.indexOf(2) < values.indexOf(10));
    assert.deepEqual(values, [...values].sort((a, b) => a - b));
  });

  test("list returns all five as NoteMeta (no chunks), newest first", async () => {
    const r = await api(app, "GET", `/api/courses/${course}/notes`);
    assert.equal(r.status, 200);
    assert.equal(r.data.length, 5);
    assert.ok(r.data.every((n: any) => n.chunks === undefined));
    assert.equal(r.data[0].fileName, "plain.txt");
  });
});

describe("acceptance: bad files give clear 400s and the app keeps working", () => {
  let course: string;
  before(async () => (course = await newCourse(app, "Bad files")));

  test(".zip → 400 Unsupported file type, nothing saved", async () => {
    const r = await upload(app, course, "archive.zip", fixture("archive.zip"));
    assert.equal(r.status, 400);
    assert.match(r.data.error, /Unsupported file type/);
    assert.deepEqual((await api(app, "GET", `/api/courses/${course}/notes`)).data, []);
    assert.ok(await stillAlive(app));
  });

  test("scanned PDF → 400 friendly 'No text found … scanned', nothing saved", async () => {
    const r = await upload(app, course, "scanned.pdf", fixture("scanned.pdf"));
    assert.equal(r.status, 400);
    assert.match(r.data.error, /No text found/);
    assert.match(r.data.error, /scanned/i);
    assert.equal(fs.existsSync(path.join(app.dataDir, "courses", course, "uploads")), false, "no upload left behind");
  });

  for (const name of ["broken.pdf", "empty.txt"]) {
    test(`${name} → 400 { error }`, async () => {
      const r = await upload(app, course, name, fixture(name));
      assert.equal(r.status, 400);
      assert.ok(isJsonError(r));
      assert.ok(await stillAlive(app));
    });
  }
});

describe("delete", () => {
  test("delete removes note JSON and original; twice → 404; list is empty again", async () => {
    const course = await newCourse(app, "Del");
    const m = (await upload(app, course, "summary.md", fixture("summary.md"))).data;
    const dir = path.join(app.dataDir, "courses", course);
    const r1 = await api(app, "DELETE", `/api/courses/${course}/notes/${m.id}`);
    assert.deepEqual([r1.status, r1.data], [200, { ok: true }]);
    assert.equal(fs.existsSync(path.join(dir, "notes", `${m.id}.json`)), false);
    assert.equal(fs.existsSync(path.join(dir, "uploads", `${m.id}.md`)), false);
    const r2 = await api(app, "DELETE", `/api/courses/${course}/notes/${m.id}`);
    assert.equal(r2.status, 404);
    assert.ok(isJsonError(r2));
    assert.deepEqual((await api(app, "GET", `/api/courses/${course}/notes`)).data, []);
  });

  test("same name can be uploaded again after delete", async () => {
    const course = await newCourse(app, "Reup");
    const m = (await upload(app, course, "summary.md", fixture("summary.md"))).data;
    await api(app, "DELETE", `/api/courses/${course}/notes/${m.id}`);
    assert.equal((await upload(app, course, "summary.md", fixture("summary.md"))).status, 201);
  });

  for (const bad of ["not-a-uuid", "..%2F..%2Fcourses", "..%5C..%5Ccourses.json", "ABC","00000000-0000-0000-0000-000000000000"]) {
    test(`note id "${bad}" → 404 { error }`, async () => {
      const course = await newCourse(app, "Ids");
      const r = await api(app, "DELETE", `/api/courses/${course}/notes/${bad}`);
      assert.equal(r.status, 404);
      assert.ok(isJsonError(r));
    });
  }
});

describe("courses and isolation", () => {
  test("notes from course A are never visible or deletable from course B", async () => {
    const a = await newCourse(app, "A");
    const b = await newCourse(app, "B");
    const m = (await upload(app, a, "summary.md", fixture("summary.md"))).data;
    assert.deepEqual((await api(app, "GET", `/api/courses/${b}/notes`)).data, []);
    assert.equal((await api(app, "DELETE", `/api/courses/${b}/notes/${m.id}`)).status, 404);
    assert.equal((await api(app, "GET", `/api/courses/${a}/notes`)).data.length, 1, "A still has its note");
    assert.equal((await upload(app, b, "summary.md", fixture("summary.md"))).status, 201, "same name allowed in another course");
  });

  for (const id of ["not-a-uuid", "11111111-1111-1111-1111-111111111111", "..%2F..%2Fetc"]) {
    test(`course "${id}": list, upload and delete → 404 { error }`, async () => {
      const list = await api(app, "GET", `/api/courses/${id}/notes`);
      const up = await upload(app, id, "summary.md", fixture("summary.md"));
      const del = await api(app, "DELETE", `/api/courses/${id}/notes/11111111-1111-1111-1111-111111111111`);
      for (const r of [list, up, del]) {
        assert.equal(r.status, 404);
        assert.ok(isJsonError(r));
      }
    });
  }

  test("deleting a course with notes removes its notes folder; its notes then 404", async () => {
    const c = await newCourse(app, "Gone");
    const m = (await upload(app, c, "lecture3.pdf", fixture("lecture3.pdf"))).data;
    assert.equal((await api(app, "DELETE", `/api/courses/${c}`)).status, 200);
    assert.equal(fs.existsSync(path.join(app.dataDir, "courses", c)), false);
    assert.equal((await api(app, "GET", `/api/courses/${c}/notes`)).status, 404);
    assert.equal((await api(app, "DELETE", `/api/courses/${c}/notes/${m.id}`)).status, 404);
    assert.equal((await upload(app, c, "summary.md", fixture("summary.md"))).status, 404);
  });
});
