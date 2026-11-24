// Review round 2: the new per-file lock / updateJson and the damaged-file and delete-order fixes.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let file: string;

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  file = path.join(app.dataDir, "courses.json");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});
beforeEach(() => fs.rm(file, { force: true }));

const create = (name: string) => api(app, "POST", "/api/courses", { name });
const list = async () => (await api(app, "GET", "/api/courses")).data as { id: string; name: string }[];

test("reads during a burst of writes never fail (Windows rename while reading)", async () => {
  const seed = await Promise.all(Array.from({ length: 5 }, (_, i) => create(`Seed ${i}`)));
  const writes = [
    ...Array.from({ length: 30 }, (_, i) => create(`New ${i}`)),
    ...seed.map((s) => api(app, "PATCH", `/api/courses/${s.data.id}`, { name: `Renamed ${s.data.name}` })),
  ];
  const reads = Array.from({ length: 100 }, () => api(app, "GET", "/api/courses"));
  const [w, r] = await Promise.all([Promise.all(writes), Promise.all(reads)]);
  assert.ok(w.every((x) => x.status === 201 || x.status === 200), JSON.stringify(w.map((x) => x.status)));
  for (const g of r) assert.ok(g.status === 200 && Array.isArray(g.data), `GET ${g.status} ${JSON.stringify(g.data)}`);
  const final = await list();
  assert.equal(final.length, 35);
  assert.equal(final.filter((c) => c.name.startsWith("Renamed ")).length, 5);
});

test("a failed change (404) releases the lock: next writes still work", async () => {
  const unknown = "00000000-0000-4000-8000-000000000000";
  const results = await Promise.all([
    api(app, "PATCH", `/api/courses/${unknown}`, { name: "x" }),
    api(app, "DELETE", `/api/courses/${unknown}`),
    create("After 404"),
  ]);
  assert.deepEqual(results.map((r) => r.status), [404, 404, 201]);
  assert.equal((await create("Again")).status, 201);
  assert.equal((await list()).length, 2);
});

test("a 404 change does not write courses.json at all", async () => {
  const r = await api(app, "PATCH", "/api/courses/00000000-0000-4000-8000-000000000000", { name: "x" });
  assert.equal(r.status, 404);
  await assert.rejects(fs.access(file), "courses.json was created by a failed change");
});

for (const content of ["{}", '{"courses": []}', "null", "﻿{}"]) {
  test(`damaged courses.json ${JSON.stringify(content)}: every route answers 500 JSON and the file is untouched`, async () => {
    await fs.writeFile(file, content, "utf8");
    const id = "11111111-1111-4111-8111-111111111111";
    const results = await Promise.all([
      api(app, "GET", "/api/courses"),
      create("X"),
      api(app, "PATCH", `/api/courses/${id}`, { name: "Y" }),
      api(app, "DELETE", `/api/courses/${id}`),
    ]);
    for (const r of results) {
      assert.equal(r.status, 500, JSON.stringify(r.data));
      assert.match(r.data.error, /courses\.json/);
    }
    assert.equal(await fs.readFile(file, "utf8"), content);
    await fs.rm(file);
    assert.equal((await create("Recovered")).status, 201, "lock still usable after errors");
  });
}

test("hand-edited '../' id: delete refuses and the entry stays listed", async () => {
  await fs.writeFile(file, JSON.stringify([{ id: "../outside", name: "Evil", createdAt: "x" }]));
  const r = await api(app, "DELETE", `/api/courses/${encodeURIComponent("../outside")}`);
  assert.equal(r.status, 500);
  assert.equal(typeof r.data.error, "string");
  assert.equal((await list()).length, 1);
});

test(
  "folder that can't be removed (file locked by another program): course stays listed, then deletes later",
  { skip: process.platform !== "win32" && "needs Windows file locking" },
  async () => {
    const c = (await create("Locked")).data;
    const locked = path.join(app.dataDir, "courses", c.id, "notes", "locked.pdf");
    await fs.mkdir(path.dirname(locked), { recursive: true });
    await fs.writeFile(locked, "x");
    // PowerShell opens the file with FileShare.None, like Word or Acrobat holding it open.
    const ps = spawn("powershell.exe", [
      "-NoProfile",
      "-Command",
      `$f=[IO.File]::Open('${locked}','Open','Read','None'); 'locked'; Start-Sleep -Seconds 20`,
    ]);
    await new Promise<void>((res) => ps.stdout.on("data", (d) => String(d).includes("locked") && res()));
    try {
      const r = await api(app, "DELETE", `/api/courses/${c.id}`);
      assert.equal(r.status, 500, JSON.stringify(r.data));
      assert.equal(typeof r.data.error, "string");
      assert.ok((await list()).some((x) => x.id === c.id), "course vanished although its folder is still there");
    } finally {
      ps.kill();
      await new Promise((res) => ps.on("exit", res));
    }
    const again = await api(app, "DELETE", `/api/courses/${c.id}`);
    assert.equal(again.status, 200, JSON.stringify(again.data));
    assert.ok(!(await list()).some((x) => x.id === c.id));
  },
);
