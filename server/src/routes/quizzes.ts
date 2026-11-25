// Quiz endpoints: list, create (writes in the background), get, answer, submit, retake, rename, delete.
import { Router } from "express";
import { HttpError } from "../errors.js";
import { activeJobs, generateQuiz } from "../quiz/generate.js";
import { gradeQuiz } from "../quiz/grade.js";
import { changeQuiz, listQuizzes, nextQuizName, quizFile, readQuiz, requireCourse, toClient, toMeta } from "../quiz/store.js";
import { courseLockKey, isId, newId, removeDir, withLock, writeJson } from "../storage.js";
import type { Quiz } from "../types.js";
import { listNotes } from "./notes.js";

export const quizzesRouter = Router();

export const MAX_QUESTIONS = 20;
const MAX_NAME = 60;
const MAX_ANSWER = 2000;

/** A "generating" quiz with no job behind it was cut off by a server restart. */
function settle(q: Quiz): Quiz {
  if (q.status === "generating" && !activeJobs.has(q.id)) {
    return { ...q, status: "failed", error: "Writing this quiz was interrupted (the app was restarted). Delete it and make a new one." };
  }
  return q;
}

const count = (v: unknown, label: string) => {
  const n = v === undefined ? 0 : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > MAX_QUESTIONS) {
    throw new HttpError(400, `${label} must be a whole number from 0 to ${MAX_QUESTIONS}.`);
  }
  return n;
};

quizzesRouter.get("/courses/:id/quizzes", async (req, res) => {
  await requireCourse(req.params.id);
  res.json((await listQuizzes(req.params.id)).map(settle).map(toMeta));
});

quizzesRouter.post("/courses/:id/quizzes", async (req, res) => {
  const courseId = req.params.id;
  await requireCourse(courseId);
  const mc = count(req.body?.mc, "Multiple choice");
  const short = count(req.body?.short, "Short answer");
  if (mc + short < 1) throw new HttpError(400, "Choose at least 1 question.");
  if (mc + short > MAX_QUESTIONS) throw new HttpError(400, `A quiz can have up to ${MAX_QUESTIONS} questions.`);

  const notes = await listNotes(courseId);
  if (!notes.length) throw new HttpError(400, "This course has no notes yet. Upload notes first.");
  const raw = req.body?.noteIds;
  let noteIds = notes.map((n) => n.id);
  if (raw !== undefined) {
    if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string")) throw new HttpError(400, "noteIds must be a list of note ids.");
    noteIds = noteIds.filter((id) => raw.includes(id));
    if (!noteIds.length) throw new HttpError(400, "Pick at least one note from this course.");
  }

  const now = new Date().toISOString();
  const quiz = await withLock(courseLockKey(courseId), async () => {
    await requireCourse(courseId);
    const q: Quiz = {
      id: newId(), courseId, name: nextQuizName(await listQuizzes(courseId)), createdAt: now, updatedAt: now,
      status: "generating", settings: { mc, short, noteIds }, progress: { done: 0, total: mc + short },
      questions: [], responses: [],
    };
    await writeJson(quizFile(courseId, q.id), q);
    return q;
  });
  void generateQuiz(courseId, quiz.id); // runs in the background; the client polls GET for progress
  res.status(202).json(toMeta(quiz));
});

quizzesRouter.get("/courses/:id/quizzes/:quizId", async (req, res) => {
  await requireCourse(req.params.id);
  res.json(toClient(settle(await readQuiz(req.params.id, req.params.quizId))));
});

/** Save one answer (answers are saved as you go, DECISIONS #73). */
quizzesRouter.put("/courses/:id/quizzes/:quizId/responses", async (req, res) => {
  const { questionId, choiceIndex, text } = req.body ?? {};
  if (!isId(questionId)) throw new HttpError(400, "questionId is required.");
  const saved = await changeQuiz(req.params.id, req.params.quizId, (q) => {
    if (q.status !== "ready") throw new HttpError(409, q.status === "submitted" ? "This quiz was already submitted." : "This quiz isn't ready yet.");
    const question = q.questions.find((x) => x.id === questionId);
    if (!question) throw new HttpError(404, "Question not found");
    const r = { questionId, choiceIndex: undefined as number | undefined, text: undefined as string | undefined };
    if (question.type === "mc") {
      if (choiceIndex !== null && (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex > 3)) throw new HttpError(400, "choiceIndex must be 0–3.");
      r.choiceIndex = choiceIndex ?? undefined;
    } else {
      if (typeof text !== "string") throw new HttpError(400, "text is required for a short answer.");
      if (text.length > MAX_ANSWER) throw new HttpError(400, `Answers can be up to ${MAX_ANSWER} characters.`);
      r.text = text;
    }
    q.responses = [...q.responses.filter((x) => x.questionId !== questionId), r];
    return r;
  });
  res.json(saved);
});

quizzesRouter.post("/courses/:id/quizzes/:quizId/submit", async (req, res) => {
  const { id: courseId, quizId } = req.params;
  await requireCourse(courseId);
  const current = await readQuiz(courseId, quizId);
  if (current.status !== "ready") throw new HttpError(409, current.status === "submitted" ? "This quiz was already submitted." : "This quiz isn't ready yet.");
  const result = await gradeQuiz(current); // may call the model (short answers); outside the lock
  const quiz = await changeQuiz(courseId, quizId, (q) => {
    if (q.status !== "ready") throw new HttpError(409, "This quiz was already submitted.");
    if (JSON.stringify(q.responses) !== JSON.stringify(current.responses)) throw new HttpError(409, "Your answers changed while grading. Submit again.");
    q.grades = result.grades;
    q.score = result.score;
    q.status = "submitted";
    return q;
  });
  res.json(toClient(quiz));
});

quizzesRouter.post("/courses/:id/quizzes/:quizId/retake", async (req, res) => {
  const quiz = await changeQuiz(req.params.id, req.params.quizId, (q) => {
    if (q.status !== "submitted") throw new HttpError(409, "Only a submitted quiz can be retaken.");
    q.status = "ready";
    q.questions = q.questions.map(({ simpler: _s, ...rest }) => rest);
    q.responses = [];
    q.grades = undefined;
    q.score = undefined;
    return q;
  });
  res.json(toClient(quiz));
});

quizzesRouter.patch("/courses/:id/quizzes/:quizId", async (req, res) => {
  const raw = req.body?.name;
  if (typeof raw !== "string" || !raw.trim()) throw new HttpError(400, "Quiz name is required.");
  const name = raw.trim().replace(/\s+/g, " ");
  if (Array.from(name).length > MAX_NAME) throw new HttpError(400, `Quiz name must be ${MAX_NAME} characters or less.`);
  const quiz = await changeQuiz(req.params.id, req.params.quizId, (q) => {
    q.name = name;
    return q;
  });
  res.json(toMeta(settle(quiz)));
});

quizzesRouter.delete("/courses/:id/quizzes/:quizId", async (req, res) => {
  const { id: courseId, quizId } = req.params;
  await requireCourse(courseId);
  if (!isId(quizId)) throw new HttpError(404, "Quiz not found");
  await withLock(courseLockKey(courseId), () =>
    withLock(quizFile(courseId, quizId), async () => {
      await readQuiz(courseId, quizId).catch((err) => {
        if (!(err instanceof HttpError && err.status === 500)) throw err; // damaged files can still be deleted
      });
      await removeDir(quizFile(courseId, quizId));
    }),
  );
  res.json({ ok: true });
});
