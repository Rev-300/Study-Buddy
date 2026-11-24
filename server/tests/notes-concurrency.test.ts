// Slice 2: requests at the same time — duplicate names, many uploads, deletes racing uploads.
import { after, afterEach, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { makePdf, multipart, newCourse, stillAlive, upload } from "./helpers/upload.ts";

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
afterEach(async () => assert.ok(await stillAlive(app)));

const MD = "# Topic\nSome real notes text.\n";
const notes = async (course: string) => (await api(app, "GET", `/api/courses/${course}/notes`)).data as any[];

describe("same time", () => {
  test("two uploads with the same name at once → one 201 and one 409, one note listed", async () => {
    const course = await newCourse(app, "Race");
    const results = await Promise.all([upload(app, course, "same.md", MD), upload(app, course, "same.md", MD)]);
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409], `got ${statuses}`);
    assert.equal((await notes(course)).length, 1);
  });

  test("five uploads of one big PDF name at once → still only one note", async () => {
    const course = await newCourse(app, "Race5");
    const pdf = makePdf(Array.from({ length: 60 }, (_, i) => `Page ${i + 1}`));
    const results = await Promise.all(Array.from({ length: 5 }, () => upload(app, course, "slides.pdf", pdf)));
    assert.equal(results.filter((r) => r.status === 201).length, 1, `statuses ${results.map((r) => r.status)}`);
    assert.equal((await notes(course)).length, 1);
  });

  test("12 different files at once → all 201 and all listed", async () => {
    const course = await newCourse(app, "Many");
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => upload(app, course, `n${i}.md`, `# N${i}\ntext ${i}`)));
    assert.ok(results.every((r) => r.status === 201), `statuses ${results.map((r) => r.status)}`);
    assert.equal((await notes(course)).length, 12);
  });

  test("deleting one note twice at once → note gone, no 500", async () => {
    const course = await newCourse(app, "Del2");
    const m = (await upload(app, course, "x.md", MD)).data;
    const rs = await Promise.all([1, 2].map(() => api(app, "DELETE", `/api/courses/${course}/notes/${m.id}`)));
    for (const r of rs) assert.ok([200, 404].includes(r.status), `status ${r.status}`);
    assert.deepEqual(await notes(course), []);
  });

  test("uploads into two courses at once never mix", async () => {
    const [a, b] = [await newCourse(app, "MixA"), await newCourse(app, "MixB")];
    await Promise.all(Array.from({ length: 6 }, (_, i) => upload(app, i % 2 ? a : b, `m${i}.md`, `# M${i}\nx`)));
    assert.deepEqual((await notes(a)).map((n) => n.fileName).sort(), ["m1.md", "m3.md", "m5.md"]);
    assert.deepEqual((await notes(b)).map((n) => n.fileName).sort(), ["m0.md", "m2.md", "m4.md"]);
    assert.ok((await notes(a)).every((n) => n.courseId === a));
  });
});

describe("course deleted while an upload is in flight", () => {
  test("no orphan course folder or note is left behind", async () => {
    const course = await newCourse(app, "Doomed");
    // Send the upload body in two halves and delete the course in between (deterministic race).
    const { body, contentType } = multipart([{ name: "late.md", data: MD }]);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const stream = new ReadableStream({
      async start(ctrl) {
        ctrl.enqueue(body.subarray(0, 60));
        await gate;
        ctrl.enqueue(body.subarray(60));
        ctrl.close();
      },
    });
    const up = fetch(`${app.base}/api/courses/${course}/notes`, {
      method: "POST", headers: { "Content-Type": contentType }, body: stream, duplex: "half",
    } as RequestInit).then(async (r) => ({ status: r.status, data: await r.text() }), (e) => ({ status: 0, data: String(e) }));
    await new Promise((r) => setTimeout(r, 300)); // server has checked the course and is waiting for the file
    const del = await api(app, "DELETE", `/api/courses/${course}`);
    release();
    const res = await up;
    assert.equal(del.status, 200);
    const dir = path.join(app.dataDir, "courses", course);
    // Either the upload failed cleanly, or it finished first and was deleted with the course.
    assert.equal(fs.existsSync(dir), false, `orphan folder left (upload answered ${res.status}): ${fs.existsSync(dir) ? fs.readdirSync(dir) : ""}`);
    assert.equal((await api(app, "GET", `/api/courses/${course}/notes`)).status, 404);
  });
});
