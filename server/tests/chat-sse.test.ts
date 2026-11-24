// Slice 0: POST /api/test-chat streams the model reply as SSE. Happy paths and thinking filters.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import { api, sse, startApp, tokensOf, type App } from "./helpers/app.ts";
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

const chat = (message: unknown) => sse(app, "/api/test-chat", { message });

describe("acceptance (slice 0)", () => {
  test("SSE headers: text/event-stream, no-cache, keep-alive", async () => {
    const url = new URL(app.base + "/api/test-chat");
    const headers = await new Promise<http.IncomingHttpHeaders>((resolve, reject) => {
      const req = http.request(url, { method: "POST", headers: { "Content-Type": "application/json" } }, (res) => {
        resolve(res.headers);
        res.resume();
      });
      req.on("error", reject);
      req.end(JSON.stringify({ message: "hi" }));
    });
    assert.match(headers["content-type"] ?? "", /^text\/event-stream/);
    assert.match(headers["cache-control"] ?? "", /no-cache/);
    assert.equal(headers["connection"], "keep-alive");
  });

  test("token events, then exactly one done event, last", async () => {
    const { res, raw, events } = await chat("hi");
    assert.equal(res.status, 200);
    assert.ok(raw.split("\n\n").filter(Boolean).every((b) => b.startsWith("data: ")), raw);
    assert.ok(events.length >= 2);
    assert.equal(events.at(-1)!.type, "done");
    assert.equal(typeof events.at(-1)!.messageId, "string");
    assert.equal(events.filter((e) => e.type === "done").length, 1);
    assert.ok(events.slice(0, -1).every((e) => e.type === "token"));
    assert.equal(tokensOf(events), "Hello world");
  });

  test("the model gets the trimmed message, stream:true and thinking turned off", async () => {
    await chat("   hello there   ");
    const body = model.calls.at(-1)!.body;
    assert.equal(body.model, "fake-model");
    assert.equal(body.stream, true);
    assert.equal(body.messages.at(-1).role, "user");
    assert.equal(body.messages.at(-1).content, "hello there");
    assert.equal(body.chat_template_kwargs?.enable_thinking, false);
  });
});

describe("input validation (no SSE, no model call)", () => {
  for (const [label, message] of [
    ["missing", undefined],
    ["empty", ""],
    ["whitespace", "  \n\t "],
    ["number", 5],
    ["array", ["hi"]],
    ["object", { text: "hi" }],
  ] as const) {
    test(`${label} message -> 400 JSON { error }`, async () => {
      const calls = model.calls.length;
      const r = await api(app, "POST", "/api/test-chat", message === undefined ? {} : { message });
      assert.equal(r.status, 400);
      assert.match(r.headers.get("content-type") ?? "", /application\/json/);
      assert.equal(typeof r.data.error, "string");
      assert.equal(model.calls.length, calls, "model must not be called");
    });
  }
});

describe("thinking never reaches the user", () => {
  test("<think> block split across chunks is removed", async () => {
    const { events } = await chat("scenario:think");
    const text = tokensOf(events);
    assert.equal(events.at(-1)!.type, "done");
    assert.ok(!text.includes("SECRET"), text);
    assert.ok(!/<\/?think>/.test(text), text);
    assert.equal(text, "Answer");
  });

  test("reasoning_content deltas are never sent", async () => {
    const { raw, events } = await chat("scenario:reasoning");
    assert.ok(!raw.includes("SECRET"), raw);
    assert.equal(tokensOf(events), "Visible");
  });

  test("reply with only a closing </think> (Qwen template opened it) hides the reasoning and the tag", async () => {
    const { raw, events } = await chat("scenario:think-only-close");
    assert.ok(!raw.includes("</think>"), `tag leaked: ${raw}`);
    assert.ok(!raw.includes("SECRET"), `reasoning leaked: ${raw}`);
    assert.equal(tokensOf(events), "Answer");
  });
});

describe("odd but valid model streams", () => {
  test("JSON line and a UTF-8 char split across network packets", async () => {
    const { events } = await chat("scenario:split-json");
    assert.equal(tokensOf(events), "café ☕ ok");
    assert.equal(events.at(-1)!.type, "done");
  });

  test("CRLF line endings, comment lines and event: fields", async () => {
    const { events } = await chat("scenario:crlf");
    assert.equal(tokensOf(events), "AB");
    assert.equal(events.at(-1)!.type, "done");
  });

  test("stream that ends without [DONE] still finishes with done", async () => {
    const { events } = await chat("scenario:no-done");
    assert.equal(tokensOf(events), "Ended");
    assert.equal(events.at(-1)!.type, "done");
  });

  test("empty reply -> done with no tokens", async () => {
    const { events } = await chat("scenario:empty");
    assert.deepEqual(events.map((e) => e.type), ["done"]);
  });

  test("unicode / huge-ish message (100 KB) is accepted", async () => {
    const { res, events } = await chat("مرحبا 👋 ".repeat(10_000));
    assert.equal(res.status, 200);
    assert.equal(events.at(-1)!.type, "done");
  });

  test("5 chats at the same time each get their own complete stream", async () => {
    const all = await Promise.all(Array.from({ length: 5 }, () => chat("hi")));
    for (const { events } of all) {
      assert.equal(tokensOf(events), "Hello world");
      assert.equal(events.at(-1)!.type, "done");
    }
  });
});
