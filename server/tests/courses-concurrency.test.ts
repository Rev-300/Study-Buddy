// Slice 1: two (or more) requests at the same time must not lose each other's changes.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});
beforeEach(async () => {
  await fs.rm(path.join(app.dataDir, "courses.json"), { force: true });
});

const create = (name: string) => api(app, "POST", "/api/courses", { name });
const list = async () => (await api(app, "GET", "/api/courses")).data as { id: string; name: string }[];

test("two creates at the same time -> both saved", async () => {
  const [a, b] = await Promise.all([create("Math"), create("History")]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  const names = (await list()).map((c) => c.name).sort();
  assert.deepEqual(names, ["History", "Math"]);
});

test("20 creates at the same time -> all 20 saved", async () => {
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => create(`Course ${i}`)));
  assert.ok(results.every((r) => r.status === 201));
  assert.equal((await list()).length, 20);
});

test("rename one course while creating another -> both changes kept", async () => {
  const a = (await create("Old name")).data;
  await Promise.all([api(app, "PATCH", `/api/courses/${a.id}`, { name: "New name" }), create("Other")]);
  const courses = await list();
  assert.equal(courses.length, 2, JSON.stringify(courses));
  assert.equal(courses.find((c) => c.id === a.id)?.name, "New name");
});

test("delete two different courses at the same time -> both gone", async () => {
  const a = (await create("A")).data;
  const b = (await create("B")).data;
  const c = (await create("C")).data;
  const [ra, rb] = await Promise.all([
    api(app, "DELETE", `/api/courses/${a.id}`),
    api(app, "DELETE", `/api/courses/${b.id}`),
  ]);
  assert.equal(ra.status, 200);
  assert.equal(rb.status, 200);
  assert.deepEqual((await list()).map((x) => x.id), [c.id]);
});

test("delete while renaming another course -> deleted course does not come back", async () => {
  const a = (await create("Delete me")).data;
  const b = (await create("Rename me")).data;
  await Promise.all([
    api(app, "DELETE", `/api/courses/${a.id}`),
    api(app, "PATCH", `/api/courses/${b.id}`, { name: "Renamed" }),
  ]);
  const courses = await list();
  assert.ok(!courses.some((x) => x.id === a.id), "deleted course resurrected");
  assert.equal(courses.find((x) => x.id === b.id)?.name, "Renamed");
});

test("courses.json is valid JSON after a burst of mixed writes", async () => {
  const seed = await Promise.all(Array.from({ length: 5 }, (_, i) => create(`S${i}`)));
  await Promise.all([
    ...seed.map((s) => api(app, "PATCH", `/api/courses/${s.data.id}`, { name: `R ${s.data.name}` })),
    ...Array.from({ length: 5 }, (_, i) => create(`N${i}`)),
  ]);
  const raw = await fs.readFile(path.join(app.dataDir, "courses.json"), "utf8");
  assert.doesNotThrow(() => JSON.parse(raw));
});
