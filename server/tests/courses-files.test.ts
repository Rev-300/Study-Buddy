// Slice 1: what happens to files on disk (delete, missing / corrupt courses.json).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, makeTempDir, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let outside: string; // a folder next to the data dir that must never be touched
let coursesFile: string;

before(async () => {
  model = await startFakeModel();
  const parent = await makeTempDir("sb-files-");
  outside = path.join(parent, "outside");
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, "keep.txt"), "keep");
  const dataDir = path.join(parent, "data");
  await fs.mkdir(dataDir);
  app = await startApp({ modelUrl: model.url, dataDir });
  coursesFile = path.join(dataDir, "courses.json");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(path.dirname(app.dataDir), { recursive: true, force: true });
});
beforeEach(async () => {
  await fs.rm(coursesFile, { force: true });
});

const create = (name: string) => api(app, "POST", "/api/courses", { name });
const exists = (p: string) => fs.access(p).then(() => true, () => false);

describe("delete removes the course folder and nothing else", () => {
  test("courses/<id>/ with nested files is removed; sibling course and outside files stay", async () => {
    const a = (await create("A")).data;
    const b = (await create("B")).data;
    const aDir = path.join(app.dataDir, "courses", a.id);
    const bDir = path.join(app.dataDir, "courses", b.id);
    await fs.mkdir(path.join(aDir, "notes"), { recursive: true });
    await fs.writeFile(path.join(aDir, "notes", "n.json"), "{}");
    await fs.mkdir(path.join(bDir, "chats"), { recursive: true });
    await fs.writeFile(path.join(bDir, "chats", "c.json"), "{}");

    const r = await api(app, "DELETE", `/api/courses/${a.id}`);
    assert.equal(r.status, 200);
    assert.equal(await exists(aDir), false, "deleted course folder is gone");
    assert.equal(await exists(path.join(bDir, "chats", "c.json")), true, "other course untouched");
    assert.equal(await exists(path.join(outside, "keep.txt")), true, "outside data dir untouched");
    assert.equal(await exists(coursesFile), true);
  });

  test("deleting a course that never had a folder works", async () => {
    const a = (await create("No folder")).data;
    assert.equal((await api(app, "DELETE", `/api/courses/${a.id}`)).status, 200);
  });

  test("a hand-edited entry with a '../' id cannot delete anything outside", async () => {
    await fs.writeFile(coursesFile, JSON.stringify([{ id: "../outside", name: "Evil", createdAt: "x" }]));
    const r = await api(app, "DELETE", `/api/courses/${encodeURIComponent("../outside")}`);
    assert.notEqual(r.status, 200, "must not report success");
    assert.equal(typeof r.data.error, "string");
    assert.equal(await exists(path.join(outside, "keep.txt")), true);
  });
});

describe("missing or corrupt courses.json", () => {
  test("missing courses.json -> GET returns []", async () => {
    const r = await api(app, "GET", "/api/courses");
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, []);
  });

  test("missing data folder entirely -> create still works", async () => {
    await fs.rm(path.join(app.dataDir, "courses"), { recursive: true, force: true });
    const r = await create("Fresh");
    assert.equal(r.status, 201);
    assert.equal(JSON.parse(await fs.readFile(coursesFile, "utf8")).length, 1);
  });

  test("garbage courses.json -> JSON 500 error, server stays up, file is NOT overwritten", async () => {
    await fs.writeFile(coursesFile, "{ this is not json");
    const g = await api(app, "GET", "/api/courses");
    assert.equal(g.status, 500);
    assert.equal(typeof g.data.error, "string");
    const p = await create("Should not clobber");
    assert.notEqual(p.status, 201);
    assert.equal(await fs.readFile(coursesFile, "utf8"), "{ this is not json", "user data preserved");
    assert.equal((await api(app, "GET", "/api/health")).status, 200);
    assert.ok(app.alive());
  });

  test("empty (0 byte) courses.json -> no crash, JSON answer", async () => {
    await fs.writeFile(coursesFile, "");
    const g = await api(app, "GET", "/api/courses");
    assert.ok(g.status === 200 || g.status === 500, `status ${g.status}`);
    assert.ok(Array.isArray(g.data) || typeof g.data.error === "string");
    assert.ok(app.alive());
  });

  test("courses.json saved with a UTF-8 BOM (Notepad / PowerShell) still loads", async () => {
    const course = { id: "11111111-1111-4111-8111-111111111111", name: "BOM", createdAt: new Date().toISOString() };
    await fs.writeFile(coursesFile, "﻿" + JSON.stringify([course]), "utf8");
    const g = await api(app, "GET", "/api/courses");
    assert.equal(g.status, 200, `got ${g.status} ${JSON.stringify(g.data)}`);
    assert.deepEqual(g.data, [course]);
  });

  for (const [label, content] of [
    ["an object {}", "{}"],
    ["null", "null"],
    ["a number", "42"],
  ]) {
    test(`courses.json holding ${label} -> GET never returns a non-array 200; POST answers JSON`, async () => {
      await fs.writeFile(coursesFile, content);
      const g = await api(app, "GET", "/api/courses");
      assert.ok(
        (g.status === 200 && Array.isArray(g.data)) || (g.status >= 500 && typeof g.data.error === "string"),
        `GET gave ${g.status} ${JSON.stringify(g.data)}`,
      );
      const p = await create("X");
      assert.equal(typeof p.data, "object", `POST gave ${p.status} ${JSON.stringify(p.data)}`);
      assert.ok(app.alive());
    });
  }
});
