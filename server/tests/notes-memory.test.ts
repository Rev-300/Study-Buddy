// Slice 2 re-review: the new parsed-note cache (routes/notes.ts) must not keep deleted notes
// in memory forever. The server runs with a small heap so a leak shows up as a crash quickly.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { newCourse, upload } from "./helpers/upload.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
before(async () => {
  model = await startFakeModel();
  // Only the child server sees this (each test file runs in its own process).
  process.env.NODE_OPTIONS = "--max-old-space-size=256";
  app = await startApp({ modelUrl: model.url });
});
after(async () => {
  await app.stop();
  await model.close();
  fs.rmSync(app.dataDir, { recursive: true, force: true });
});

test("upload → list → remove a 4 MB note 40 times: memory is freed (server on a 256 MB heap survives)", async () => {
  const course = await newCourse(app, "Memory");
  const buf = Buffer.alloc(4 * 1024 * 1024, "Backprop notes line about gradients.\n");
  for (let i = 0; i < 40; i++) {
    const up = await upload(app, course, `big${i}.txt`, buf);
    assert.equal(up.status, 201, `upload ${i}: ${JSON.stringify(up.data).slice(0, 120)}`);
    const list = await api(app, "GET", `/api/courses/${course}/notes`).catch(() => null);
    assert.ok(list, `list request ${i} failed: ${/FATAL ERROR.*/.exec(app.logs())?.[0] ?? "connection lost"}`);
    const del = await api(app, "DELETE", `/api/courses/${course}/notes/${up.data.id}`).catch(() => null);
    assert.ok(del?.status === 200, `remove ${i} failed: ${/FATAL ERROR.*/.exec(app.logs())?.[0] ?? del?.status}`);
  }
  assert.ok(app.alive());
});

test("create course → upload → list → delete course, 40 times: memory is freed", async () => {
  const buf = Buffer.alloc(4 * 1024 * 1024, "Backprop notes line about gradients.\n");
  for (let i = 0; i < 40; i++) {
    const course = await newCourse(app, `Mem ${i}`);
    const up = await upload(app, course, "big.txt", buf);
    assert.equal(up.status, 201, `upload ${i}: ${JSON.stringify(up.data).slice(0, 120)}`);
    const list = await api(app, "GET", `/api/courses/${course}/notes`).catch(() => null);
    assert.ok(list, `list request ${i} failed: ${/FATAL ERROR.*/.exec(app.logs())?.[0] ?? "connection lost"}`);
    const del = await api(app, "DELETE", `/api/courses/${course}`).catch(() => null);
    assert.ok(del?.status === 200, `course delete ${i} failed: ${/FATAL ERROR.*/.exec(app.logs())?.[0] ?? del?.status}`);
  }
  assert.ok(app.alive());
});
