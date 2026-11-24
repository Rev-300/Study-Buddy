// Slice 0: /api/test-chat when the model is down, errors, hangs, sends garbage, or the browser leaves.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { api, parseSse, sse, startApp, tokensOf, type App } from "./helpers/app.ts";
import { startFakeModel, waitFor } from "./helpers/fake-model.ts";

const IDLE_MS = 1500;
let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url, idleMs: IDLE_MS });
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

const chat = (message: string, signal?: AbortSignal) => sse(app, "/api/test-chat", { message }, signal);

/** Ends with exactly one error event and no done event. */
function assertEndsWithError(events: { type: string; error?: string }[], pattern?: RegExp) {
  assert.ok(events.length > 0, "no events at all");
  const last = events.at(-1)!;
  assert.equal(last.type, "error", JSON.stringify(events));
  assert.equal(events.filter((e) => e.type === "error").length, 1);
  assert.ok(!events.some((e) => e.type === "done"), "done must not be sent after a failure");
  assert.ok(last.error && last.error.length > 0);
  if (pattern) assert.match(last.error!, pattern);
}

describe("model errors become one error event", () => {
  test("model HTTP 500 -> error event with status and body snippet", async () => {
    const { res, events } = await chat("scenario:http500");
    assert.equal(res.status, 200);
    assertEndsWithError(events, /Model request failed: 500 boom/);
  });

  test("error object inside the stream -> error event", async () => {
    const { events } = await chat("scenario:stream-error");
    assertEndsWithError(events, /model overloaded/);
  });

  test("after an in-stream error the model request is closed (no runaway generation)", async () => {
    await chat("scenario:stream-error");
    const closed = await waitFor(() => !!model.last("stream-error")?.closed, 3000);
    assert.ok(closed, "server kept reading/holding the model stream after giving up");
  });

  test("garbage data line -> friendly error event, server stays up", async () => {
    const { events } = await chat("scenario:garbage");
    assertEndsWithError(events);
    assert.match(events.at(-1)!.error, /model/i, `raw parser error shown to user: ${events.at(-1)!.error}`);
    assert.equal((await api(app, "GET", "/api/health")).status, 200);
  });

  test("after a garbage line the model request is closed", async () => {
    await chat("scenario:garbage");
    const closed = await waitFor(() => !!model.last("garbage")?.closed, 3000);
    assert.ok(closed, "model stream left open after parse failure");
  });

  test("model connection cut mid-stream -> error event, not done", async () => {
    const { events } = await chat("scenario:cut-off");
    assertEndsWithError(events);
  });
});

describe("timeouts (idle timeout set to 1.5 s for tests)", () => {
  test("model never answers -> error event after the idle timeout, model request aborted", async () => {
    const t0 = Date.now();
    const { events } = await chat("scenario:hang");
    const took = Date.now() - t0;
    assertEndsWithError(events, /timed out/i);
    assert.ok(took >= IDLE_MS - 100 && took < IDLE_MS + 3000, `took ${took} ms`);
    assert.ok(await waitFor(() => !!model.last("hang")?.aborted, 2000), "model request not aborted");
  });

  test("model goes silent after the first token -> partial text then error", async () => {
    const { events } = await chat("scenario:hang-after-headers");
    assert.equal(tokensOf(events), "first ");
    assertEndsWithError(events, /timed out/i);
  });

  test("slow but steady reply longer than the idle timeout is NOT cut off", async () => {
    const t0 = Date.now();
    const { events } = await chat("scenario:slow-finite");
    assert.ok(Date.now() - t0 > IDLE_MS, "scenario should outlast the idle timeout");
    assert.equal(events.at(-1)!.type, "done", JSON.stringify(events.at(-1)));
    assert.equal(tokensOf(events), "w0 w1 w2 w3 w4 w5 w6 w7 ");
  });
});

describe("browser disconnects", () => {
  test("aborting the request aborts the model request", async () => {
    const ctrl = new AbortController();
    const res = await fetch(app.base + "/api/test-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "scenario:slow" }),
      signal: ctrl.signal,
    });
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    assert.match(first, /"type":"token"/);
    ctrl.abort();
    const aborted = await waitFor(() => !!model.last("slow")?.aborted, 3000);
    assert.ok(aborted, "model kept generating after the browser left");
    assert.equal((await api(app, "GET", "/api/health")).status, 200);
  });

  test("aborting before the model sends headers also aborts it", async () => {
    const ctrl = new AbortController();
    const p = chat("scenario:hang", ctrl.signal).catch(() => null);
    assert.ok(await waitFor(() => !!model.last("hang") && !model.last("hang")!.closed, 2000));
    const call = model.last("hang")!;
    ctrl.abort();
    await p;
    assert.ok(await waitFor(() => call.aborted, 1000), "model request not aborted on early disconnect");
  });
});

describe("model is down", () => {
  test("nothing listening at QWEN_BASE_URL -> clear error event; health still ok", async () => {
    // Port 9: nothing listens. Long idle timeout so "refused" (slow on Windows) wins over "timed out".
    const down = await startApp({ modelUrl: "http://127.0.0.1:9/v1", idleMs: 15_000 });
    try {
      const res = await fetch(down.base + "/api/test-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hi" }),
      });
      const events = parseSse(await res.text());
      assertEndsWithError(events, /can't reach/);
      assert.equal((await api(down, "GET", "/api/health")).status, 200);
    } finally {
      await down.stop();
      await fs.rm(down.dataDir, { recursive: true, force: true });
    }
  });
});
