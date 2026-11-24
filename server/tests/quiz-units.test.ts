// Slice 4 break-it: unit tests for JSON extraction, validation and batch planning (no server, no model).
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import type { Chunk } from "../src/types.ts";

let parse: typeof import("../src/quiz/parse.ts");
let gen: typeof import("../src/quiz/generate.ts");
let store: typeof import("../src/quiz/store.ts");

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.QWEN_BASE_URL = "http://127.0.0.1:9/v1"; // never called
  process.env.QWEN_MODEL = "fake-model";
  process.env.DATA_DIR = path.join(os.tmpdir(), "sb-quiz-unit-unused");
  parse = await import("../src/quiz/parse.ts");
  gen = await import("../src/quiz/generate.ts");
  store = await import("../src/quiz/store.ts");
});

const chunk = (i: number, text = `text ${i}`): Chunk =>
  ({ id: `c${i}`, noteId: "n", fileName: "f.pdf", location: { kind: "page", value: i }, text }) as Chunk;

describe("extractJson", () => {
  test("plain, fenced, chatter before", () => {
    assert.deepEqual(parse.extractJson('{"a":1}'), { a: 1 });
    assert.deepEqual(parse.extractJson('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parse.extractJson('Sure! {"a":1}'), { a: 1 });
  });

  test("chatter with braces AFTER the JSON still parses", () => {
    assert.deepEqual(parse.extractJson('{"a":1}\n\nNote: I used the {sourceTag} format.'), { a: 1 });
  });

  test("no object → throws", () => {
    assert.throws(() => parse.extractJson("no json"));
    assert.throws(() => parse.extractJson("}{"));
  });
});

describe("validateQuestions", () => {
  const mc = (extra: Record<string, unknown> = {}) => ({ type: "mc", question: "Q?", choices: ["a", "b", "c", "d"], answerIndex: 2, explanation: "e", sourceTag: "[f.pdf p.1]", ...extra });

  test("keeps the right answer when shuffling (1000 runs)", () => {
    for (let i = 0; i < 1000; i++) {
      const [q] = parse.validateQuestions({ questions: [mc()] }, [chunk(1)]);
      assert.equal(q.choices![q.answerIndex!], "c");
      assert.deepEqual([...q.choices!].sort(), ["a", "b", "c", "d"]);
    }
  });

  test("tag tolerance: case, spaces, missing brackets; wrong page rejected", () => {
    const ok = (tag: string) => parse.validateQuestions({ questions: [mc({ sourceTag: tag })] }, [chunk(1)]).length;
    assert.equal(ok("[F.PDF  p.1]"), 1);
    assert.equal(ok("f.pdf p.1"), 1);
    assert.equal(ok("[f.pdf p.2]"), 0);
    assert.equal(ok("[f.pdf p.1][f.pdf p.2]"), 0);
  });

  test("not an object / no list → []", () => {
    for (const raw of [null, undefined, 5, "x", [], { questions: {} }]) assert.deepEqual(parse.validateQuestions(raw, [chunk(1)]), []);
  });

  test("a null item does not throw", () => {
    assert.doesNotThrow(() => parse.validateQuestions({ questions: [null, mc()] }, [chunk(1)]));
  });
});

describe("planBatches", () => {
  const sum = (bs: { mc: number; short: number }[]) => bs.reduce((n, b) => n + b.mc + b.short, 0);

  test("splits into batches of at most 5 with the right totals per type", () => {
    for (const [mc, short] of [[1, 0], [0, 1], [5, 0], [6, 4], [12, 8], [0, 20], [19, 1], [7, 0]]) {
      const bs = gen.planBatches(Array.from({ length: 50 }, (_, i) => chunk(i)), mc, short);
      assert.equal(bs.length, Math.ceil((mc + short) / 5));
      assert.ok(bs.every((b) => b.mc + b.short <= 5 && b.mc + b.short > 0 && b.chunks.length > 0));
      assert.equal(bs.reduce((n, b) => n + b.mc, 0), mc, `${mc}/${short}`);
      assert.equal(sum(bs), mc + short);
    }
  });

  test("only one chunk but 20 questions → every batch still gets excerpts", () => {
    const bs = gen.planBatches([chunk(1)], 20, 0);
    assert.equal(bs.length, 4);
    assert.ok(bs.every((b) => b.chunks.length === 1));
  });

  test("excerpts per batch stay under ~8,000 chars and cover later pages too", () => {
    const all = Array.from({ length: 100 }, (_, i) => chunk(i, "x".repeat(990)));
    const bs = gen.planBatches(all, 10, 0);
    for (const b of bs) assert.ok(b.chunks.reduce((n, c) => n + c.text.length, 0) <= 8000);
    const pages = bs.flatMap((b) => b.chunks.map((c) => c.location.value as number));
    assert.ok(Math.max(...pages) > 50, `only early pages used: ${pages}`);
  });
});

describe("nextQuizName", () => {
  const q = (name: string) => ({ name }) as any;
  test("first free number, case-insensitive", () => {
    assert.equal(store.nextQuizName([]), "Quiz 1");
    assert.equal(store.nextQuizName([q("Quiz 1"), q("quiz 2")]), "Quiz 3");
    assert.equal(store.nextQuizName([q("Quiz 2")]), "Quiz 1");
    assert.equal(store.nextQuizName([q("Quiz 1"), q("Quiz 3")]), "Quiz 2");
  });
});
