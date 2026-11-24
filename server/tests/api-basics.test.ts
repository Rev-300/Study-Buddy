// Slice 0: health, unknown routes, error format { error } for bad requests.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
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

test("GET /api/health -> { ok: true, model }", async () => {
  const r = await api(app, "GET", "/api/health");
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { ok: true, model: "fake-model" });
});

test("health does not call the model", async () => {
  const before = model.calls.length;
  await api(app, "GET", "/api/health");
  assert.equal(model.calls.length, before);
});

for (const [method, url] of [
  ["GET", "/api/nope"],
  ["GET", "/api/courses/x/y/z"],
  ["PUT", "/api/courses"],
  ["DELETE", "/api/courses"],
  ["GET", "/api/test-chat"],
  ["POST", "/api/health"],
]) {
  test(`${method} ${url} -> 404 JSON { error }`, async () => {
    const r = await api(app, method, url);
    assert.equal(r.status, 404);
    assert.match(r.headers.get("content-type") ?? "", /application\/json/);
    assert.equal(typeof r.data.error, "string");
  });
}

for (const url of ["/api/courses", "/api/test-chat"]) {
  test(`POST ${url} with invalid JSON -> 400 { error }`, async () => {
    const r = await api(app, "POST", url, undefined, '{"name": "Math",');
    assert.equal(r.status, 400);
    assert.equal(r.data.error, "Invalid JSON body");
  });

  test(`POST ${url} with a 2 MB body -> 413 JSON { error }, server stays up`, async () => {
    const r = await api(app, "POST", url, { name: "x".repeat(2_000_000), message: "x".repeat(2_000_000) });
    assert.equal(r.status, 413);
    assert.equal(typeof r.data.error, "string");
    assert.equal((await api(app, "GET", "/api/health")).status, 200);
  });
}

test("error responses do not leak stack traces", async () => {
  const r = await api(app, "POST", "/api/courses", undefined, "{bad");
  assert.ok(!JSON.stringify(r.data).includes("at "), JSON.stringify(r.data));
});
