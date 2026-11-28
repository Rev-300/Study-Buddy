// Scoring on Submit: multiple choice checked here; short answers graded by the model (DECISIONS #71).
import { HttpError } from "../errors.js";
import { chat } from "../llm.js";
import { gradeSystem, gradeUser, RETRY_JSON } from "../prompts.js";
import type { Quiz, QuizGrade, Verdict } from "../types.js";
import { QUIZ_TIMEOUT_MS } from "./generate.js";
import { extractJson } from "./parse.js";

const POINTS: Record<Verdict, number> = { correct: 1, partial: 0.5, wrong: 0 };

async function gradeShortAnswers(items: { id: string; question: string; answer: string; student: string }[]) {
  const messages = [
    { role: "system" as const, content: gradeSystem },
    { role: "user" as const, content: gradeUser(items) },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await chat(attempt === 0 ? messages : [...messages, { role: "user", content: RETRY_JSON }], { temperature: 0, maxTokens: 3000, timeoutMs: QUIZ_TIMEOUT_MS });
      const grades = (extractJson(reply) as { grades?: unknown }).grades;
      if (!Array.isArray(grades)) continue;
      const out = new Map<string, { verdict: Verdict; feedback: string }>();
      for (const g of grades as Record<string, unknown>[]) {
        const v = typeof g.verdict === "string" ? g.verdict.toLowerCase() : "";
        if (typeof g.id === "string" && (v === "correct" || v === "partial" || v === "wrong")) {
          out.set(g.id, { verdict: v, feedback: typeof g.feedback === "string" ? g.feedback.slice(0, 400) : "" });
        }
      }
      if (items.every((i) => out.has(i.id))) return out;
    } catch (err) {
      if ((err as Error).message.startsWith("Model")) throw new HttpError(502, "Couldn't reach the model to grade your short answers. Your answers are saved; try Submit again.");
    }
  }
  throw new HttpError(502, "The model couldn't grade your short answers. Your answers are saved; try Submit again.");
}

/** Grades every question and returns grades + score (does not save). */
export async function gradeQuiz(quiz: Quiz): Promise<{ grades: QuizGrade[]; score: NonNullable<Quiz["score"]> }> {
  const response = new Map(quiz.responses.map((r) => [r.questionId, r]));
  const shortItems = quiz.questions
    .filter((q) => q.type === "short" && response.get(q.id)?.text?.trim())
    .map((q, i) => ({ key: `q${i + 1}`, q }));
  const verdicts = shortItems.length
    ? await gradeShortAnswers(
        shortItems.map(({ key, q }) => ({ id: key, question: q.question, answer: q.answer ?? "", student: response.get(q.id)!.text!.trim().slice(0, 2000) })),
      )
    : new Map();
  const keyOf = new Map(shortItems.map(({ key, q }) => [q.id, key]));

  const grades: QuizGrade[] = quiz.questions.map((q) => {
    const r = response.get(q.id);
    if (q.type === "mc") {
      const verdict: Verdict = r?.choiceIndex === q.answerIndex ? "correct" : "wrong";
      return { questionId: q.id, verdict, points: POINTS[verdict], feedback: r?.choiceIndex === undefined ? "No answer given." : undefined };
    }
    const g = keyOf.has(q.id) ? verdicts.get(keyOf.get(q.id)!) : undefined;
    if (!g) return { questionId: q.id, verdict: "wrong", points: 0, feedback: "No answer given." };
    return { questionId: q.id, verdict: g.verdict, points: POINTS[g.verdict as Verdict], feedback: g.feedback };
  });
  const points = grades.reduce((n, g) => n + g.points, 0);
  const total = quiz.questions.length;
  return { grades, score: { points, total, percent: total ? Math.round((points / total) * 100) : 0 } };
}
