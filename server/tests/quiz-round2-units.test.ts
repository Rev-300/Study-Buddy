// Slice 4 break-it, round 2 (units): brace-matching JSON extraction. Kept apart from the
// server tests because the slow cases block this process (and its keep-alive sockets).
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";

let parse: typeof import("../src/quiz/parse.ts");
before(async () => {
  process.env.NODE_ENV = "test";
  process.env.QWEN_BASE_URL = "http://127.0.0.1:9/v1"; // never called
  process.env.QWEN_MODEL = "fake-model";
  process.env.DATA_DIR = path.join(os.tmpdir(), "sb-quiz-unit-unused");
  parse = await import("../src/quiz/parse.ts");
});

describe("extractJson (brace matching)", () => {
  test("braces and escaped quotes inside strings, chatter with braces before and after", () => {
    const obj = { questions: [{ question: 'What is {x} in "f(x) = {1}"? \\ ok', choices: ["}", "{", "\"}\"", "a"] }] };
    const json = JSON.stringify(obj);
    assert.deepEqual(parse.extractJson(json), obj);
    assert.deepEqual(parse.extractJson(`I'll use {braces} and "quotes {" here.\n${json}\nThat {was} it }`), obj);
    assert.deepEqual(parse.extractJson("```json\n" + json + "\n```\n```json\n{\"other\":1}\n```"), obj);
  });

  test("truncated JSON (model ran out of tokens) → no question list comes out of it (an inner object at most)", () => {
    const json = JSON.stringify({ questions: Array.from({ length: 50 }, (_, i) => ({ question: `q${i}`, x: { y: i } })) });
    let out: unknown;
    try {
      out = parse.extractJson(json.slice(0, -5));
    } catch {
      return;
    }
    assert.ok(!Array.isArray((out as any)?.questions), JSON.stringify(out).slice(0, 100));
    assert.deepEqual(parse.validateQuestions(out, []), []);
  });

  test("a huge garbage reply ('{' × 60,000) is rejected quickly (doesn't freeze the server)", () => {
    const t = Date.now();
    assert.throws(() => parse.extractJson("{".repeat(60_000)));
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms (blocks every request while it runs)`);
  });

  test('a huge garbage reply (\'{"\' × 30,000) is rejected quickly', () => {
    const t = Date.now();
    assert.throws(() => parse.extractJson('{"'.repeat(30_000)));
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
  });
});
