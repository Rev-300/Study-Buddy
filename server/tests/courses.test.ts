// Slice 1: courses CRUD, acceptance checks and input validation.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UNKNOWN = "00000000-0000-4000-8000-000000000000";

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

const create = (name: unknown) => api(app, "POST", "/api/courses", { name });
const list = async () => (await api(app, "GET", "/api/courses")).data as any[];

describe("acceptance (slice 1)", () => {
  test("create -> list -> rename -> list -> delete -> gone", async () => {
    const c = await create("Math");
    assert.equal(c.status, 201);
    assert.match(c.data.id, UUID);
    assert.equal(c.data.name, "Math");
    assert.ok(!Number.isNaN(Date.parse(c.data.createdAt)));
    assert.ok((await list()).some((x) => x.id === c.data.id && x.name === "Math"));

    const r = await api(app, "PATCH", `/api/courses/${c.data.id}`, { name: "History" });
    assert.equal(r.status, 200);
    assert.equal(r.data.name, "History");
    assert.equal(r.data.createdAt, c.data.createdAt);
    assert.ok((await list()).some((x) => x.id === c.data.id && x.name === "History"));

    const d = await api(app, "DELETE", `/api/courses/${c.data.id}`);
    assert.equal(d.status, 200);
    assert.deepEqual(d.data, { ok: true });
    assert.ok(!(await list()).some((x) => x.id === c.data.id));
  });

  test("courses survive a server restart", async () => {
    const c = await create("Survivor");
    await app.stop();
    app = await startApp({ modelUrl: model.url, dataDir: app.dataDir });
    assert.ok((await list()).some((x) => x.id === c.data.id && x.name === "Survivor"));
  });

  test("courses.json on disk is a Course[] and no .tmp files are left behind", async () => {
    await create("Disk check");
    const onDisk = JSON.parse(await fs.readFile(path.join(app.dataDir, "courses.json"), "utf8"));
    assert.ok(Array.isArray(onDisk));
    for (const c of onDisk) assert.deepEqual(Object.keys(c).sort(), ["createdAt", "id", "name"]);
    const leftovers = (await fs.readdir(app.dataDir)).filter((f) => f.endsWith(".tmp"));
    assert.deepEqual(leftovers, []);
  });
});

describe("create: name validation", () => {
  for (const [label, name] of [
    ["empty string", ""],
    ["spaces only", "   "],
    ["tabs/newlines only", "\t\n \r\n"],
    ["missing", undefined],
    ["null", null],
    ["number", 42],
    ["boolean", true],
    ["array", ["Math"]],
    ["object", { en: "Math" }],
  ] as const) {
    test(`${label} -> 400 { error }`, async () => {
      const before = (await list()).length;
      const r = await create(name);
      assert.equal(r.status, 400);
      assert.equal(typeof r.data.error, "string");
      assert.equal((await list()).length, before, "nothing was saved");
    });
  }

  test("no body / non-JSON content type -> 400", async () => {
    const r1 = await api(app, "POST", "/api/courses");
    assert.equal(r1.status, 400);
    const r2 = await fetch(app.base + "/api/courses", { method: "POST", body: "name=Math" });
    assert.equal(r2.status, 400);
  });

  test("JSON array body -> 400", async () => {
    const r = await api(app, "POST", "/api/courses", ["Math"]);
    assert.equal(r.status, 400);
  });

  test("trims and collapses whitespace", async () => {
    const r = await create("   Linear \t\n  Algebra   ");
    assert.equal(r.status, 201);
    assert.equal(r.data.name, "Linear Algebra");
  });

  test("60 chars is OK, 61 chars -> 400", async () => {
    assert.equal((await create("a".repeat(60))).status, 201);
    const r = await create("b".repeat(61));
    assert.equal(r.status, 400);
    assert.match(r.data.error, /60/);
  });

  test("60 chars plus surrounding spaces is OK (trimmed first)", async () => {
    const r = await create(`   ${"c".repeat(60)}   `);
    assert.equal(r.status, 201);
    assert.equal(r.data.name.length, 60);
  });

  test("huge name (100k chars) -> 400, server stays up", async () => {
    const r = await create("x".repeat(100_000));
    assert.equal(r.status, 400);
    assert.equal((await api(app, "GET", "/api/health")).status, 200);
  });

  test("unicode names round-trip (accents, Arabic, emoji, HTML)", async () => {
    for (const name of ["Mathématiques", "الرياضيات", "Physics 📐🧪", "<script>alert(1)</script>"]) {
      const r = await create(name);
      assert.equal(r.status, 201, name);
      assert.equal(r.data.name, name);
      assert.ok((await list()).some((x) => x.id === r.data.id && x.name === name));
    }
  });
});

describe("rename / delete: bad ids and bad input", () => {
  test("rename with empty name -> 400 and name unchanged", async () => {
    const c = await create("Keep me");
    const r = await api(app, "PATCH", `/api/courses/${c.data.id}`, { name: "  " });
    assert.equal(r.status, 400);
    assert.ok((await list()).some((x) => x.id === c.data.id && x.name === "Keep me"));
  });

  test("rename to 61 chars -> 400", async () => {
    const c = await create("Short");
    const r = await api(app, "PATCH", `/api/courses/${c.data.id}`, { name: "z".repeat(61) });
    assert.equal(r.status, 400);
  });

  for (const id of [UNKNOWN, "not-a-uuid", "..%2F..%2Fcourses.json", "%2E%2E", "123", UNKNOWN.toUpperCase()]) {
    test(`PATCH and DELETE /api/courses/${id} -> 404 { error }`, async () => {
      const before = await list();
      const p = await api(app, "PATCH", `/api/courses/${id}`, { name: "Hacked" });
      assert.equal(p.status, 404);
      assert.equal(typeof p.data.error, "string");
      const d = await api(app, "DELETE", `/api/courses/${id}`);
      assert.equal(d.status, 404);
      assert.equal(typeof d.data.error, "string");
      assert.deepEqual(await list(), before);
      await fs.access(path.join(app.dataDir, "courses.json"));
    });
  }

  test("deleting the same course twice -> second is 404", async () => {
    const c = await create("Twice");
    assert.equal((await api(app, "DELETE", `/api/courses/${c.data.id}`)).status, 200);
    assert.equal((await api(app, "DELETE", `/api/courses/${c.data.id}`)).status, 404);
  });

  test("rename keeps the id and createdAt, ignores extra fields", async () => {
    const c = await create("Fields");
    const r = await api(app, "PATCH", `/api/courses/${c.data.id}`, {
      name: "Fields 2",
      id: UNKNOWN,
      createdAt: "1999-01-01T00:00:00.000Z",
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { ...c.data, name: "Fields 2" });
  });
});
