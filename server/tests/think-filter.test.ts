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

test("fuzz: 3,000 random tag-like texts without a full tag come out unchanged in random pieces", () => {
  let seed = 42;
  const rand = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  const alphabet = ["<", "/", ">", "t", "h", "i", "n", "k", " ", "\n", "a", "<thin", "</thin", "k>"];
  let checked = 0;
  while (checked < 3000) {
    const text = Array.from({ length: 1 + rand(40) }, () => alphabet[rand(alphabet.length)]).join("");
    if (text.includes("<think>") || text.includes("</think>")) continue;
    const f = new ThinkFilter();
    let out = "";
    for (let i = 0; i < text.length; ) {
      const n = 1 + rand(6);
      out += f.push(text.slice(i, i + n));
      i += n;
    }
    assert.equal(out + f.flush(), text, `input ${JSON.stringify(text)}`);
    checked++;
  }
});

describe("thinking is removed", () => {
  const cases: [string, string, string][] = [
    ["empty think block at start (thinking off)", "<think>\n\n</think>\n\nHello there", "Hello there"],
    ["think block before a long answer", `<think>${"plan ".repeat(100)}</think>\n${LONG_ANSWER}`, LONG_ANSWER],
  ];
  for (const [name, input, expected] of cases) {
    for (const size of SIZES) {
      test(`${name} (pieces of ${size})`, () => assert.equal(run(input, size)[1], expected));
    }
  }

  // Orphan </think> (DECISIONS #54): the tag is never shown and the answer after it is.
  // Text before it is dropped only when it hasn't been shown yet (same chunk / chat()).
  const orphans: [string, string, string][] = [
    ["short orphan </think>", "Let me think about it.</think>\n\nThe answer is 4.", "The answer is 4."],
    ["orphan </think> then a long answer", `short plan</think>${LONG_ANSWER}`, LONG_ANSWER],
  ];
  for (const [name, input, answer] of orphans) {
    for (const size of SIZES) {
      test(`${name}: tag never shown, answer shown (pieces of ${size})`, () => {
        const [, all] = run(input, size);
        assert.ok(!all.includes("</think>") && !all.includes("</"), all);
        assert.ok(all.endsWith(answer), all);
      });
    }
    test(`${name}: reasoning in the same chunk is dropped`, () => assert.equal(run(input, 100_000)[1], answer));
    test(
      `${name}: reasoning split from the tag is dropped too`,
      { todo: "known limit (DECISIONS #54): reasoning already streamed before the tag stays visible" },
      () => assert.equal(run(input, 3)[1], answer),
    );
  }

  test("orphan </think> whose tag is split across chunks is still removed", () => {
    const f = new ThinkFilter();
    const out = ["Hello", " there</th", "ink>", " friend"].map((p) => f.push(p)).join("") + f.flush();
    assert.ok(!out.includes("</th") && !out.includes("ink>"), out);
    assert.ok(out.endsWith("friend"), out);
  });

  test(
    "orphan </think> mid-answer keeps the space between words",
    () => {
      const f = new ThinkFilter();
      const out = ["The answer", " is</think> 4"].map((p) => f.push(p)).join("") + f.flush();
      assert.equal(out, "The answer is 4");
    },
  );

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

  test("a short reply streams from the first push (no start hold, DECISIONS #54)", () => {
    const f = new ThinkFilter();
    const pieces = ["Hi! ", "How ", "can ", "I ", "help?"];
    const outs = pieces.map((p) => f.push(p));
    assert.equal(outs[0], "Hi! ", "first push held back");
    assert.deepEqual(outs, pieces, "every piece shown as it arrives");
    assert.equal(f.flush(), "");
  });

  test("only a possible partial tag at the end is held, then released", () => {
    const f = new ThinkFilter();
    assert.equal(f.push("a <"), "a ");
    assert.equal(f.push("b"), "<b");
    assert.equal(f.push(" x </"), " x ");
    assert.equal(f.push("p>"), "</p>");
  });

  test("after the first text, later text is not held back", () => {
    const f = new ThinkFilter();
    f.push(LONG_ANSWER);
    assert.equal(f.push("next"), "next");
  });
});
