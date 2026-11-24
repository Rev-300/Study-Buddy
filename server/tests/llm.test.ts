// Unit tests for llm.ts: ThinkFilter and the non-streaming chat() call, against the fake model.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import { startFakeModel } from "./helpers/fake-model.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let llm: typeof import("../src/llm.ts");

before(async () => {
  model = await startFakeModel();
  // env.ts reads these at import time. DATA_DIR is never written by llm.ts.
  process.env.NODE_ENV = "test";
  process.env.QWEN_BASE_URL = model.url;
  process.env.QWEN_MODEL = "fake-model";
  process.env.DATA_DIR = path.join(os.tmpdir(), "sb-llm-unit-unused");
  process.env.LLM_IDLE_TIMEOUT_MS = "1000";
  llm = await import("../src/llm.ts");
});
after(() => model.close());

/** Feeds text into a ThinkFilter in pieces of `size` chars. */
function filtered(text: string, size: number): string {
  const f = new llm.ThinkFilter();
  let out = "";
  for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
  return out + f.flush();
}

describe("ThinkFilter", () => {
  const cases: [string, string, string][] = [
    ["plain text untouched", "Hello world", "Hello world"],
    ["think block removed", "<think>secret</think>Answer", "Answer"],
    ["whitespace after </think> dropped", "<think>x</think>\n\n Answer", "Answer"],
    ["two think blocks", "A<think>1</think>B<think>2</think>C", "ABC"],
    ["lookalike '<thinking' kept", "I <thinking cap> on", "I <thinking cap> on"],
    ["trailing '<thi' kept at the end", "a < b <thi", "a < b <thi"],
    ["comparison kept", "if a<b and b>c", "if a<b and b>c"],
    ["unclosed think hides the rest", "Hi<think>never closed", "Hi"],
  ];
  for (const [name, input, expected] of cases) {
    for (const size of [1, 2, 3, 7, 1000]) {
      test(`${name} (pieces of ${size})`, () => assert.equal(filtered(input, size), expected));
    }
  }

  test("orphan </think> (opening tag was in the prompt) is not shown", () => {
    const out = filtered("reasoning here</think>Answer", 4);
    assert.ok(!out.includes("</think>"), out);
  });
});

describe("chat() (non-streaming, used for quiz JSON)", () => {
  test("returns content with <think> removed and ignores reasoning_content", async () => {
    const text = await llm.chat([{ role: "user", content: "scenario:json-reply" }]);
    assert.equal(text, '{"ok":true}');
    const body = model.last("json-reply")!.body;
    assert.equal(body.stream, false);
  });

  test("orphan </think> (no opening tag): reasoning and tag dropped, JSON kept", async () => {
    assert.equal(await llm.chat([{ role: "user", content: "scenario:json-orphan" }]), '{"ok":true}');
  });

  test("HTTP 500 -> throws 'Model request failed: 500 ...'", async () => {
    await assert.rejects(llm.chat([{ role: "user", content: "scenario:http500" }]), /Model request failed: 500 boom/);
  });

  test("hang -> rejects with a timeout after the idle limit", async () => {
    const t0 = Date.now();
    await assert.rejects(llm.chat([{ role: "user", content: "scenario:hang" }]), /timed out/i);
    assert.ok(Date.now() - t0 < 4000);
  });

  test("caller abort -> rejects quickly and aborts the model request", async () => {
    const ctrl = new AbortController();
    const p = llm.chat([{ role: "user", content: "scenario:hang" }], { signal: ctrl.signal });
    setTimeout(() => ctrl.abort(new Error("Client disconnected")), 100);
    await assert.rejects(p, /Client disconnected/);
  });

  test("an already-aborted signal does not call the model", async () => {
    const ctrl = new AbortController();
    ctrl.abort(new Error("gone"));
    const calls = model.calls.length;
    await assert.rejects(llm.chat([{ role: "user", content: "hi" }], { signal: ctrl.signal }));
    assert.equal(model.calls.length, calls, "model was called with an already-aborted signal");
  });
});

describe("chatStream()", () => {
  test("onToken gets only visible text; return value equals the joined tokens", async () => {
    const seen: string[] = [];
    const full = await llm.chatStream([{ role: "user", content: "scenario:think" }], (t) => seen.push(t));
    assert.equal(seen.join(""), "Answer");
    assert.equal(full, "Answer");
  });
});
