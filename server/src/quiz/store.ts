// Quiz files: data/courses/<id>/quizzes/<quizId>.json. All writes under the course lock (like chats).
import fs from "node:fs/promises";
import path from "node:path";
import { HttpError } from "../errors.js";
import { getCourse } from "../routes/courses.js";
import { courseDir, courseLockKey, isId, readJson, updateJson, withLock } from "../storage.js";
import type { Quiz, QuizMeta } from "../types.js";

export const quizzesDir = (courseId: string) => path.join(courseDir(courseId), "quizzes");
export const quizFile = (courseId: string, quizId: string) => path.join(quizzesDir(courseId), `${quizId}.json`);

export async function requireCourse(courseId: string) {
  const course = await getCourse(courseId);
  if (!course) throw new HttpError(404, "Course not found");
  return course;
}

export async function readQuiz(courseId: string, quizId: string): Promise<Quiz> {
  if (!isId(quizId)) throw new HttpError(404, "Quiz not found");
  let quiz: Quiz | null | undefined;
  try {
    quiz = await readJson<Quiz | null | undefined>(quizFile(courseId, quizId), undefined);
  } catch (err) {
    if (err instanceof SyntaxError) throw new HttpError(500, "This quiz's file is damaged. You can delete the quiz.");
    throw err;
  }
  if (quiz === undefined) throw new HttpError(404, "Quiz not found");
  const ok =
    !!quiz && typeof quiz === "object" && Array.isArray(quiz.questions) && Array.isArray(quiz.responses) &&
    typeof quiz.name === "string" && typeof quiz.createdAt === "string" && typeof quiz.status === "string" &&
    !!quiz.settings && !!quiz.progress;
  if (!ok) throw new HttpError(500, "This quiz's file is damaged. You can delete the quiz.");
  return quiz as Quiz; // shape checked just above
}

/** Locked read-change-save; a course deleted meanwhile can't get the file written back. */
export function changeQuiz<R>(courseId: string, quizId: string, change: (q: Quiz) => R | Promise<R>): Promise<R> {
  return withLock(courseLockKey(courseId), async () => {
    await requireCourse(courseId);
    return updateJson(quizFile(courseId, quizId), () => readQuiz(courseId, quizId), async (q) => {
      const result = await change(q);
      q.updatedAt = new Date().toISOString();
      return result;
    });
  });
}

export async function listQuizzes(courseId: string): Promise<Quiz[]> {
  let files: string[] = [];
  try {
    files = (await fs.readdir(quizzesDir(courseId))).filter((f) => /^[0-9a-f-]{36}\.json$/i.test(f));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const quizzes: Quiz[] = [];
  for (const f of files) {
    try {
      quizzes.push(await readQuiz(courseId, f.slice(0, -5)));
    } catch {
      console.warn(`Skipping unreadable quiz file ${f}`);
    }
  }
  return quizzes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function toMeta(q: Quiz): QuizMeta {
  const { id, courseId, name, createdAt, updatedAt, status, progress, score } = q;
  return { id, courseId, name, createdAt, updatedAt, status, progress, score, questionCount: q.questions.length };
}

/** What the browser may see: answers, explanations and grades only after Submit. */
export function toClient(q: Quiz): Quiz {
  if (q.status === "submitted") return q;
  return {
    ...q,
    questions: q.questions.map(({ answerIndex: _a, answer: _b, explanation: _e, simpler: _s, ...rest }) => ({ ...rest, explanation: "" })),
    grades: undefined,
    score: undefined,
  };
}

/** "Quiz 1", "Quiz 2"… the first number not used by a quiz in this course. */
export function nextQuizName(existing: Quiz[]): string {
  const names = new Set(existing.map((q) => q.name.toLowerCase()));
  let n = existing.length + 1;
  for (let i = 1; i <= existing.length + 1; i++) {
    if (!names.has(`quiz ${i}`)) {
      n = i;
      break;
    }
  }
  return `Quiz ${n}`;
}
