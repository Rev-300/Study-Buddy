// Slice 2: chunk.ts rules (plan/03-core-modules.md): ~1,000 chars, 150 overlap, never spans
// two locations, no empty chunks, no text lost.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import os from "node:os";

let chunk: typeof import("../src/chunk.ts");

before(async () => {
  // chunk.ts imports storage.ts → env.ts; give it a harmless test env (nothing is written).
  Object.assign(process.env, { NODE_ENV: "test", DATA_DIR: os.tmpdir(), QWEN_BASE_URL: "http://127.0.0.1:9/v1", QWEN_MODEL: "none" });
  chunk = await import("../src/chunk.ts");
});

const squash = (s: string) => s.replace(/\s+/g, "");

/**
 * Checks that the chunks, laid end to end with their overlaps removed, give back exactly the
 * input text (ignoring whitespace). Returns a description of the first problem, or "".
 */
function lostText(input: string, chunks: string[]): string {
  const S = squash(input);
  let pos = 0;
  for (const [i, raw] of chunks.entries()) {
    const c = squash(raw);
    let k = Math.min(c.length, pos, 300); // overlap is at most ~150 chars
    while (k > 0 && S.slice(pos - k, pos) !== c.slice(0, k)) k--;
    const fresh = c.slice(k);
    if (S.slice(pos, pos + fresh.length) !== fresh) {
      return `chunk ${i} does not continue the text at ${pos}: expected ${JSON.stringify(S.slice(pos, pos + 40))}, got ${JSON.stringify(fresh.slice(0, 40))}`;
    }
    pos += fresh.length;
  }
  return pos === S.length ? "" : `text after position ${pos} of ${S.length} is missing: ${JSON.stringify(S.slice(pos, pos + 40))}`;
}

/** Deterministic letters with no repeats a checker could confuse with overlap. */
function noise(n: number, seed = 7): string {
  let x = seed, out = "";
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out += String.fromCharCode(97 + ((x >> 16) % 26));
  }
  return out;
}

const sentence = (i: number) => `Sentence number ${i} explains gradient descent and learning rates in plain words. `;
const prose = (n: number) => Array.from({ length: n }, (_, i) => sentence(i)).join("");

const INPUTS: Record<string, string> = {
  "prose sentences": prose(80),
  "paragraphs with blank lines": Array.from({ length: 30 }, (_, i) => `Paragraph ${i}. ${prose(3)}\n\n`).join(""),
  "one huge word, no spaces": noise(5000),
  "one long sentence with spaces, no punctuation": Array.from({ length: 900 }, (_, i) => `w${i}`).join(" "),
  "many short lines": Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n"),
  "arabic and emoji": Array.from({ length: 120 }, (_, i) => `مرحبا بالعالم ${i} 😀 تعلم الآلة. `).join(""),
  "space exactly at the cut point": Array.from({ length: 6 }, (_, i) => noise(850, i + 1) + " ").join(""),
  "lines that start with punctuation": Array.from({ length: 40 }, (_, i) => `Topic ${i} is covered here.\n...and more\n?\n.NET and .env files matter.`).join("\n"),
};

describe("splitText: size and emptiness", () => {
  test("empty and whitespace-only text gives no chunks", () => {
    assert.deepEqual(chunk.splitText(""), []);
    assert.deepEqual(chunk.splitText("   \n\n\t  "), []);
  });

  test("short text is one trimmed chunk", () => {
    assert.deepEqual(chunk.splitText("  Hello world.  "), ["Hello world."]);
  });

  test("exactly CHUNK_SIZE chars stays one chunk; one more splits", () => {
    assert.equal(chunk.splitText("a".repeat(chunk.CHUNK_SIZE)).length, 1);
    assert.ok(chunk.splitText("a ".repeat(chunk.CHUNK_SIZE / 2 + 1)).length >= 2);
  });

  for (const [name, input] of Object.entries(INPUTS)) {
    test(`every chunk is non-empty and at most ${1000} chars: ${name}`, () => {
      const out = chunk.splitText(input);
      assert.ok(out.length >= 2, "input is long enough to need several chunks");
      for (const [i, c] of out.entries()) {
        assert.ok(c.trim().length > 0, `chunk ${i} is empty`);
        assert.ok(c.length <= chunk.CHUNK_SIZE, `chunk ${i} has ${c.length} chars`);
      }
    });
  }
});

describe("splitText: no text lost, overlap", () => {
  for (const [name, input] of Object.entries(INPUTS)) {
    test(`all text survives (whitespace aside): ${name}`, () => {
      assert.equal(lostText(input, chunk.splitText(input)), "");
    });
  }

  test("consecutive prose chunks overlap by roughly 150 chars (not 0, not more than 150)", () => {
    const out = chunk.splitText(prose(80));
    for (let i = 1; i < out.length; i++) {
      const prev = out[i - 1];
      let k = Math.min(prev.length, out[i].length);
      while (k > 0 && !prev.endsWith(out[i].slice(0, k))) k--;
      assert.ok(k >= 50 && k <= chunk.OVERLAP, `chunk ${i} overlaps the previous by ${k} chars`);
    }
  });

  test("no chunk is just a copy of the previous chunk's overlap", () => {
    for (const [name, input] of Object.entries(INPUTS)) {
      const out = chunk.splitText(input);
      for (let i = 1; i < out.length; i++) {
        assert.ok(!out[i - 1].endsWith(out[i]), `${name}: chunk ${i} (${out[i].length} chars) adds nothing new`);
      }
    }
  });
});

describe("chunkBlocks: locations", () => {
  test("a chunk never spans two locations and keeps its block's location", () => {
    const a = "PAGEONE " + prose(30);
    const b = "PAGETWO " + prose(30).replace(/Sentence/g, "Satz");
    const out = chunk.chunkBlocks("note-1", "l.pdf", [
      { text: a, location: { kind: "page", value: "1" } },
      { text: "   ", location: { kind: "page", value: "2" } },
      { text: b, location: { kind: "page", value: "3" } },
    ]);
    assert.ok(out.length >= 4);
    for (const c of out) {
      assert.equal(c.noteId, "note-1");
      assert.equal(c.fileName, "l.pdf");
      const fromA = c.text.includes("Sentence"), fromB = c.text.includes("Satz");
      assert.ok(!(fromA && fromB), "chunk mixes text from two pages");
      assert.equal(c.location.value, fromA ? "1" : "3");
    }
    assert.ok(!out.some((c) => c.location.value === "2"), "empty page made a chunk");
    assert.equal(new Set(out.map((c) => c.id)).size, out.length, "chunk ids are unique");
    assert.equal(lostText(a, out.filter((c) => c.location.value === "1").map((c) => c.text)), "");
  });

  test("first chunk of the second block does not carry overlap from the first block", () => {
    const out = chunk.chunkBlocks("n", "f", [
      { text: prose(20), location: { kind: "slide", value: "1" } },
      { text: "Second slide text.", location: { kind: "slide", value: "2" } },
    ]);
    assert.equal(out.at(-1)!.text, "Second slide text.");
  });
});
