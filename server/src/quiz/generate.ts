// Writes a quiz in the background, 5 questions per model call (DECISIONS #72), saving progress as it goes.
import { HttpError } from "../errors.js";
import { chat } from "../llm.js";
import { fitExcerpts, quizSystem, quizUser, RETRY_JSON } from "../prompts.js";
import { listNotes } from "../routes/notes.js";
import { withLock } from "../storage.js";
import type { Chunk, QuizQuestion } from "../types.js";
import { extractJson, validateQuestions } from "./parse.js";
import { changeQuiz } from "./store.js";

export const BATCH = 5;
// A batch arrives in one piece (no streaming), so allow time for the whole reply.
// LLM_IDLE_TIMEOUT_MS is only set by tests (short timeouts); real runs use 5 minutes.
export const QUIZ_TIMEOUT_MS = Number(process.env.QUIZ_TIMEOUT_MS) || Number(process.env.LLM_IDLE_TIMEOUT_MS) || 300_000;
const CHUNKS_PER_QUESTION = 2;
const MAX_BATCH_CHARS = 8000;

/** Quizzes being written right now (a "generating" quiz not in here was interrupted by a restart). */
export const activeJobs = new Set<string>();

type Batch = { mc: number; short: number; chunks: Chunk[] };

/** Splits the wanted questions into batches of 5 and gives each batch evenly spread excerpts. */
export function planBatches(all: Chunk[], mc: number, short: number): Batch[] {
  const total = mc + short;
  const count = Math.ceil(total / BATCH);
  // Evenly spaced picks over the selected notes, so later pages are quizzed too (not just the first).
  const want = Math.min(all.length, total * CHUNKS_PER_QUESTION);
  const picks = Array.from({ length: want }, (_, i) => all[Math.floor((i * all.length) / want)]);
  // Spread the two types evenly over the quiz (e.g. 6 mc + 4 short → mc,short,mc,mc,short…), then cut into 5s.
  const types = Array.from({ length: total }, (_, i) => (Math.floor(((i + 1) * mc) / total) > Math.floor((i * mc) / total) ? "mc" : "short"));
  const batches: Batch[] = [];
  for (let b = 0; b < count; b++) {
    const slice = types.slice(b * BATCH, (b + 1) * BATCH);
    // Interleave: batch b takes every count-th pick, so each batch spans all the notes.
    const own = picks.filter((_, i) => i % count === b);
    batches.push({
      mc: slice.filter((t) => t === "mc").length,
      short: slice.filter((t) => t === "short").length,
      chunks: fitExcerpts(own.length ? own : picks, MAX_BATCH_CHARS),
    });
  }
  return batches;
}

/** One batch: ask, validate, retry once if fewer than half are usable. */
async function writeBatch(batch: Batch): Promise<QuizQuestion[]> {
  const messages = [
    { role: "system" as const, content: quizSystem },
    { role: "user" as const, content: quizUser(batch.mc, batch.short, batch.chunks) },
  ];
  const need = batch.mc + batch.short;
  // Only questions of the asked-for types count (5 short answers don't help a 5-mc batch).
  const usable = (qs: QuizQuestion[]) =>
    Math.min(batch.mc, qs.filter((q) => q.type === "mc").length) + Math.min(batch.short, qs.filter((q) => q.type === "short").length);
  let best: QuizQuestion[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply = "";
    try {
      reply = await chat(attempt === 0 ? messages : [...messages, { role: "user", content: RETRY_JSON }], { temperature: 0.4, maxTokens: 4000, timeoutMs: QUIZ_TIMEOUT_MS });
      const seenText = new Set<string>();
      const valid = validateQuestions(extractJson(reply), batch.chunks).filter((q) => {
        const key = q.question.toLowerCase();
        return !seenText.has(key) && !!seenText.add(key);
      });
      if (usable(valid) > usable(best)) best = valid;
    } catch (err) {
      if ((err as Error).message.startsWith("Model")) throw err; // model down/timeout: no point retrying
    }
    if (usable(best) >= Math.ceil(need / 2)) break;
  }
  const mc = best.filter((q) => q.type === "mc").slice(0, batch.mc);
  const short = best.filter((q) => q.type === "short").slice(0, batch.short);
  return [...mc, ...short];
}

export async function generateQuiz(courseId: string, quizId: string): Promise<void> {
  activeJobs.add(quizId);
  try {
    // One quiz at a time: the local model can only do one thing quickly.
    await withLock("model:quiz", async () => {
      const quiz = await changeQuiz(courseId, quizId, (q) => q);
      const selected = new Set(quiz.settings.noteIds);
      const notes = (await listNotes(courseId)).filter((n) => selected.has(n.id)).reverse(); // oldest first
      const chunks = notes.flatMap((n) => n.chunks);
      if (!chunks.length) throw new HttpError(400, "The chosen notes are no longer in this course.");

      const batches = planBatches(chunks, quiz.settings.mc, quiz.settings.short);
      const seen = new Set<string>();
      let stoppedEarly = false;
      for (const batch of batches) {
        let written: QuizQuestion[];
        try {
          written = await writeBatch(batch);
        } catch (err) {
          // The model failed partway: keep the batches already written (if any) instead of losing them.
          const done = (await changeQuiz(courseId, quizId, (q) => q.questions.length));
          if (!done) throw err;
          stoppedEarly = true;
          break;
        }
        // No repeats, within this batch or across batches.
        const fresh = written.filter((q) => {
          const key = q.question.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        await changeQuiz(courseId, quizId, (q) => {
          q.questions.push(...fresh);
          q.progress.done = Math.min(q.progress.total, q.progress.done + batch.mc + batch.short);
        });
      }
      await changeQuiz(courseId, quizId, (q) => {
        const wanted = q.settings.mc + q.settings.short;
        if (!q.questions.length) {
          q.status = "failed";
          q.error = "The model couldn't write usable questions from these notes. Try again, or pick other notes.";
          return;
        }
        q.status = "ready";
        if (q.questions.length < wanted) {
          q.note = `Only ${q.questions.length} of ${wanted} questions could be written${stoppedEarly ? " (the model stopped responding)" : ""}.`;
        }
      });
    });
  } catch (err) {
    const gone = err instanceof HttpError && err.status === 404; // quiz or course deleted meanwhile
    if (!gone) {
      const raw = (err as Error).message;
      if (raw.startsWith("Model")) console.warn(`Quiz ${quizId} failed: ${raw}`); // the details go to the server log only
      const msg = raw.startsWith("Model timed out")
        ? "The model took too long to write this quiz. Check that Bionic is running, then try again with fewer questions."
        : raw.startsWith("Model")
          ? "Couldn't reach the model to write this quiz. Check that Bionic is running, then try again."
          : raw;
      await changeQuiz(courseId, quizId, (q) => {
        q.status = "failed";
        q.error = msg;
      }).catch(() => {});
    }
  } finally {
    activeJobs.delete(quizId);
  }
}
