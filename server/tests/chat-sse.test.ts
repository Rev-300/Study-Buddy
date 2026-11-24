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

  // DECISIONS #54: no start hold. An orphan </think> is never shown; text before it is dropped
  // only if it hasn't been streamed yet.
  test("orphan </think> in its own chunk: the tag never reaches the user, the answer does", async () => {
    const { raw, events } = await chat("scenario:think-only-close");
    assert.ok(!raw.includes("</think>"), `tag leaked: ${raw}`);
    assert.ok(tokensOf(events).endsWith("Answer"), tokensOf(events));
    assert.equal(events.at(-1)!.type, "done");
  });

  test(
    "orphan </think> split from the reasoning: the reasoning is hidden too",
    { todo: "known limit (DECISIONS #54): reasoning already streamed before the tag stays visible" },
    async () => {
      const { raw } = await chat("scenario:think-only-close");
      assert.ok(!raw.includes("SECRET"), `reasoning leaked: ${raw}`);
    },
  );

  test("orphan </think> in the same chunk as the reasoning: both hidden", async () => {
    const { raw, events } = await chat("scenario:think-only-close-same-chunk");
    assert.ok(!raw.includes("</think>") && !raw.includes("SECRET"), raw);
    assert.equal(tokensOf(events), "Answer");
  });
});

describe("streaming is progressive (DECISIONS #54: no start hold)", () => {
  test("a short slow reply arrives word by word, the first token well before the end", async () => {
    const t0 = Date.now();
    const res = await fetch(app.base + "/api/test-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "scenario:short-slow" }),
    });
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let raw = "";
    let firstTokenAt = -1;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      raw += value;
      if (firstTokenAt === -1 && raw.includes('"type":"token"')) firstTokenAt = Date.now() - t0;
    }
    const total = Date.now() - t0;
    const events = raw.split("\n\n").filter(Boolean).map((b) => JSON.parse(b.slice(6)));
    assert.equal(tokensOf(events), "Hi! How can I help?");
    assert.ok(events.filter((e) => e.type === "token").length >= 4, "reply arrived as one block");
    assert.ok(firstTokenAt >= 0 && firstTokenAt < total - 900, `first token at ${firstTokenAt} ms of ${total} ms`);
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
