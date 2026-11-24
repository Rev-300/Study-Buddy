// Review round 2: the rewritten ThinkFilter (server/src/think-filter.ts). Pure unit tests.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ThinkFilter } from "../src/think-filter.ts";

/** Feeds text into a ThinkFilter in pieces of `size` chars; returns [text shown before flush, all text]. */
function run(text: string, size: number): [string, string] {
  const f = new ThinkFilter();
  let out = "";
  for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
  return [out, out + f.flush()];
}

const SIZES = [1, 2, 3, 5, 8, 13, 1000];
const LONG_ANSWER = "Photosynthesis turns light into chemical energy. ".repeat(6); // ~300 chars

describe("plain text is never changed", () => {
  for (const text of [
    "Hi!",
    LONG_ANSWER,
    "Use a < b and c > d, and HTML like </b> or <br/>.",
    "Words like <thinking> and </thinking> are not tags.",
    "Ends with a lone <",
    "Ends with </thin",
  ]) {
    for (const size of SIZES) {
      test(`${JSON.stringify(text.slice(0, 30))}… (pieces of ${size})`, () => {
        assert.equal(run(text, size)[1], text);
      });
    }
  }
});

describe("thinking is removed", () => {
  const cases: [string, string, string][] = [
    ["empty think block at start (thinking off)", "<think>\n\n</think>\n\nHello there", "Hello there"],
    ["short orphan </think>", "Let me think about it.</think>\n\nThe answer is 4.", "The answer is 4."],
    ["think block before a long answer", `<think>${"plan ".repeat(100)}</think>\n${LONG_ANSWER}`, LONG_ANSWER],
    ["orphan </think> then a long answer", `short plan</think>${LONG_ANSWER}`, LONG_ANSWER],
  ];
  for (const [name, input, expected] of cases) {
    for (const size of SIZES) {
      test(`${name} (pieces of ${size})`, () => assert.equal(run(input, size)[1], expected));
    }
  }

  test("a 5,000-char think block does not pile up in memory", () => {
    const f = new ThinkFilter();
    f.push("<think>");
    for (let i = 0; i < 5000; i++) f.push("x");
    assert.ok((f as unknown as { buf: string }).buf.length < 10);
    assert.equal(f.push("</think>Done") + f.flush(), "Done");
  });

  test(
    "orphan </think> after LONG reasoning (> 120 chars) is hidden too",
    { todo: "design limit of START_HOLD=120: long reasoning without <think> leaks; only matters if Bionic ignores enable_thinking" },
    () => {
      const reasoning = "Okay, the user said hi. I should greet them back warmly and offer help with studying. ".repeat(4);
      const [, all] = run(`${reasoning}</think>\n\nHello! How can I help?`, 4);
      assert.equal(all, "Hello! How can I help?");
    },
  );
});

describe("streaming still streams", () => {
  test("a long plain answer starts showing before the reply ends", () => {
    const [before] = run(LONG_ANSWER, 4);
    assert.ok(before.length > 0, "nothing shown until flush");
    assert.ok(LONG_ANSWER.startsWith(before));
  });

  test("at most the first 120 chars are held back", () => {
    const f = new ThinkFilter();
    let shownAt = -1;
    for (let i = 0; i < LONG_ANSWER.length; i++) {
      if (f.push(LONG_ANSWER[i]) && shownAt === -1) shownAt = i + 1;
    }
    assert.ok(shownAt > 0 && shownAt <= 121, `first text shown after ${shownAt} chars`);
  });

  test("after the first text, later text is not held back", () => {
    const f = new ThinkFilter();
    f.push(LONG_ANSWER);
    assert.equal(f.push("next"), "next");
  });
});
