// Turning the model's quiz reply into checked questions. Anything invalid is dropped, never trusted.
import { randomInt } from "node:crypto";
import { citeTag } from "../prompts.js";
import { newId } from "../storage.js";
import type { Chunk, QuizQuestion } from "../types.js";

const MAX_TEXT = 600;

/** Finds the JSON object in a reply (tolerates ``` fences and chatter around it). */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("no JSON object in reply");
  return JSON.parse(cleaned.slice(start, end + 1));
}

const str = (v: unknown, max = MAX_TEXT) => (typeof v === "string" && v.trim() && v.trim().length <= max ? v.trim() : null);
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
