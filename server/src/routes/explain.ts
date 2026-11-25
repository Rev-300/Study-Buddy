// Re-explain a chat answer, quiz explanation, or text snippet in simpler words, streaming over SSE.
import { Router } from "express";
import { HttpError } from "../errors.js";
import { chatStream } from "../llm.js";
import { explainMessages, fitExcerpts, isNotCovered } from "../prompts.js";
import { changeQuiz, readQuiz } from "../quiz/store.js";
import { clientGone, sendEvent, startSse } from "../sse.js";
import { isId } from "../storage.js";
import type { Chunk } from "../types.js";
import { changeChat, readChat, requireCourse } from "./chats.js";
import { listNotes } from "./notes.js";

export const explainRouter = Router();

const MAX_TEXT = 12_000;
const MAX_SOURCES = 20;
const busy = new Set<string>();

type Target =
  | { kind: "chat"; chatId: string; messageId: string; text: string; chunkIds: string[]; key: string; doneId: string }
  | { kind: "quiz"; quizId: string; questionId: string; text: string; chunkIds: string[]; key: string; doneId: string }
  | { kind: "text"; text: string; chunkIds: string[]; key?: undefined; doneId: string };

async function resolveTarget(courseId: string, body: Record<string, unknown>): Promise<Target> {
  const { chatId, messageId, quizId, questionId, text, sources } = body;
  const hasChat = chatId !== undefined || messageId !== undefined;
  const hasQuiz = quizId !== undefined || questionId !== undefined;
  if (hasChat && hasQuiz) throw new HttpError(400, "Provide either chatId/messageId or quizId/questionId, not both.");

  if (hasChat) {
    if (typeof chatId !== "string" || typeof messageId !== "string") {
      throw new HttpError(400, "chatId and messageId must both be provided.");
    }
    const chat = await readChat(courseId, chatId);
    const msg = isId(messageId) ? chat.messages.find((m) => m.id === messageId) : undefined;
    if (!msg) throw new HttpError(404, "Message not found");
    if (msg.role !== "assistant") throw new HttpError(400, "Only Study Buddy's answers can be explained simpler.");
    if (!msg.content.trim() || isNotCovered(msg.content)) {
      throw new HttpError(400, "This answer has nothing from your notes to explain.");
    }
    return {
      kind: "chat",
      chatId,
      messageId,
      text: msg.content,
      chunkIds: (msg.sources ?? []).map((s) => s.chunkId),
      key: `chat:${courseId}:${chatId}:${messageId}`,
      doneId: messageId,
    };
  }

  if (hasQuiz) {
    if (typeof quizId !== "string" || typeof questionId !== "string") {
      throw new HttpError(400, "quizId and questionId must both be provided.");
    }
    const quiz = await readQuiz(courseId, quizId);
    if (quiz.status !== "submitted") throw new HttpError(409, "Submit this quiz before explaining its answers.");
    const q = isId(questionId) ? quiz.questions.find((x) => x.id === questionId) : undefined;
    if (!q) throw new HttpError(404, "Question not found");
    const right = q.type === "mc" ? (q.choices?.[q.answerIndex ?? -1] ?? "") : (q.answer ?? "");
    const combined = `Question: ${q.question}\nAnswer: ${right}\nExplanation: ${q.explanation}`.trim();
    if (!combined) throw new HttpError(400, "Nothing to explain for this question.");
    return {
      kind: "quiz",
      quizId,
      questionId,
      text: combined,
      chunkIds: q.source?.chunkId ? [q.source.chunkId] : [],
      key: `quiz:${courseId}:${quizId}:${questionId}`,
      doneId: questionId,
    };
  }

  const rawText = typeof text === "string" ? text.trim() : "";
  if (!rawText) throw new HttpError(400, "text is required.");
  if (rawText.length > MAX_TEXT) throw new HttpError(400, `Text can be up to ${MAX_TEXT} characters.`);
  const chunkIds: string[] = [];
  if (sources !== undefined) {
    if (!Array.isArray(sources) || sources.length > MAX_SOURCES) {
      throw new HttpError(400, `sources must be a list of up to ${MAX_SOURCES} items.`);
    }
    for (const s of sources) {
      if (!s || typeof s !== "object" || !isId((s as { chunkId?: unknown }).chunkId)) {
        throw new HttpError(400, "Each source must have a valid chunkId.");
      }
      chunkIds.push((s as { chunkId: string }).chunkId);
    }
  }
  return { kind: "text", text: rawText, chunkIds, doneId: "" };
}

async function loadChunks(courseId: string, chunkIds: string[]): Promise<Chunk[]> {
  if (!chunkIds.length) return [];
  const wanted = new Set(chunkIds);
  const byId = new Map<string, Chunk>();
  for (const note of await listNotes(courseId)) {
    for (const c of note.chunks) {
      if (wanted.has(c.id)) byId.set(c.id, c);
    }
    if (byId.size === wanted.size) break;
  }
  const ordered: Chunk[] = [];
  for (const id of wanted) {
    const c = byId.get(id);
    if (c) ordered.push(c);
  }
  return fitExcerpts(ordered);
}

async function saveSimpler(courseId: string, target: Target, simpler: string) {
  try {
    if (target.kind === "chat") {
      await changeChat(courseId, target.chatId, (chat) => {
        const m = chat.messages.find((x) => x.id === target.messageId);
        if (!m) return;
        m.simpler = simpler;
        chat.updatedAt = new Date().toISOString();
      });
    } else if (target.kind === "quiz") {
      await changeQuiz(courseId, target.quizId, (quiz) => {
        if (quiz.status !== "submitted") return;
        const q = quiz.questions.find((x) => x.id === target.questionId);
        if (q) q.simpler = simpler;
      });
    }
  } catch (err) {
    // Deleted while streaming: nothing to save into.
    if (!(err instanceof HttpError && err.status === 404)) throw err;
  }
}

explainRouter.post("/courses/:id/explain", async (req, res) => {
  const courseId = req.params.id;
  await requireCourse(courseId);
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  const target = await resolveTarget(courseId, req.body as Record<string, unknown>);
  if (target.key && busy.has(target.key)) {
    throw new HttpError(409, "Already explaining this item. Wait for it to finish or stop it first.");
  }
  if (target.key) busy.add(target.key);

  try {
    const chunks = await loadChunks(courseId, target.chunkIds);
    startSse(res);
    const signal = clientGone(res);

    let answer = "";
    let failure: Error | null = null;
    try {
      await chatStream(explainMessages(target.text, chunks), (t) => {
        answer += t;
        sendEvent(res, { type: "token", text: t });
      }, { signal });
    } catch (err) {
      failure = err as Error;
    }

    if (answer.trim()) {
      try {
        await saveSimpler(courseId, target, answer);
      } catch (err) {
        if (!failure) failure = err as Error;
      }
    }

    if (!signal.aborted) {
      if (!failure && !answer.trim()) failure = new Error("The model sent an empty explanation. Please try again.");
      if (failure) sendEvent(res, { type: "error", error: failure.message });
      else sendEvent(res, { type: "done", messageId: target.doneId });
    }
    res.end();
  } finally {
    if (target.key) busy.delete(target.key);
  }
});
