// Turning the model's quiz reply into checked questions. Anything invalid is dropped, never trusted.
import { randomInt } from "node:crypto";
import { citeTag } from "../prompts.js";
import { newId } from "../storage.js";
import type { Chunk, QuizQuestion } from "../types.js";

const MAX_TEXT = 600;
const MAX_REPLY = 60_000; // a 20-question reply is ~30k characters
const MAX_STARTS = 8; // "{" positions to try before giving up

/**
 * Finds the first complete JSON object in a reply. Tolerates ``` fences and chatter before or
 * after it, even chatter containing braces: the object's end is found by matching braces.
 */
export function extractJson(text: string): unknown {
  // Bounded work: a runaway reply (a model stuck repeating "{") must not freeze the server.
  const cleaned = text.slice(0, MAX_REPLY).replace(/```(?:json)?/gi, "");
  let tries = 0;
  for (let start = cleaned.indexOf("{"); start !== -1 && tries++ < MAX_STARTS; start = cleaned.indexOf("{", start + 1)) {
    const end = matchingBrace(cleaned, start);
    if (end === -1) continue;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      /* not JSON from here; try the next "{" */
    }
  }
  throw new Error("no JSON object in reply");
}

/** Index of the "}" closing the "{" at `start` (skipping braces inside strings), or -1. */
function matchingBrace(s: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  return -1;
}

const str = (v: unknown, max = MAX_TEXT) => {
  const s = typeof v === "number" && Number.isFinite(v) ? String(v) : v; // e.g. choices [2, 4, 6, 8]
  return typeof s === "string" && s.trim() && s.trim().length <= max ? s.trim() : null;
};
const normTag = (t: string) => t.trim().replace(/^\[|\]$/g, "").replace(/\s+/g, " ").toLowerCase();

/** Fisher–Yates shuffle of the choices; answerIndex follows the right answer. */
function shuffleChoices(choices: string[], answerIndex: number) {
  const order = choices.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { choices: order.map((i) => choices[i]), answerIndex: order.indexOf(answerIndex) };
}

/** Valid questions from a parsed reply. `chunks` are the excerpts the model was given. */
export function validateQuestions(raw: unknown, chunks: Chunk[]): QuizQuestion[] {
  const list = (raw as { questions?: unknown })?.questions;
  if (!Array.isArray(list)) return [];
  const byTag = new Map(chunks.map((c) => [normTag(citeTag(c.fileName, c.location)), c]));
  const out: QuizQuestion[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const q = item as Record<string, unknown>;
    const question = str(q.question);
    const explanation = str(q.explanation) ?? "";
    const chunk = typeof q.sourceTag === "string" ? byTag.get(normTag(q.sourceTag)) : undefined;
    if (!question || !chunk) continue;
    const source = { fileName: chunk.fileName, location: chunk.location, chunkId: chunk.id };
    if (q.type === "mc") {
      const choices = Array.isArray(q.choices) ? q.choices.map((c) => str(c, 300)) : [];
      const distinct = new Set(choices.map((c) => c?.toLowerCase()));
      const idx = q.answerIndex;
      if (choices.length !== 4 || choices.some((c) => !c) || distinct.size !== 4) continue;
      if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx > 3) continue;
      out.push({ id: newId(), type: "mc", question, explanation, source, ...shuffleChoices(choices as string[], idx) });
    } else if (q.type === "short") {
      const answer = str(q.answer);
      if (!answer) continue;
      out.push({ id: newId(), type: "short", question, answer, explanation, source });
    }
  }
  return out;
}
