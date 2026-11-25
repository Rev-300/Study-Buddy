// Ask a question in a chat: save it → search this course's notes → stream the answer → save it.
// SSE events: sources, token…, then done (or error). See plan/02-data-and-api.md.
import { Router } from "express";
import { HttpError } from "../errors.js";
import { chatStream } from "../llm.js";
import { answerMessages, fitExcerpts, isNotCovered } from "../prompts.js";
import { search } from "../search.js";
import { clientGone, sendEvent, startSse } from "../sse.js";
import { newId } from "../storage.js";
import type { Message, Source } from "../types.js";
import { changeChat, NEW_CHAT_TITLE, readChat, requireCourse } from "./chats.js";

export const messagesRouter = Router();

const MAX_QUESTION = 4000;
const TITLE_CHARS = 50;
// Chats with an answer still streaming: a second question waits for the first.
const busy = new Set<string>();

/** "What does the learning rate do in gradient descent?" → "What does the learning rate do in gradient…" */
function titleFrom(question: string): string {
  const words = question.replace(/\s+/g, " ").trim();
  const chars = Array.from(words);
  if (chars.length <= TITLE_CHARS) return words;
  const cut = chars.slice(0, TITLE_CHARS).join("");
  return cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : cut.length) + "…";
}

messagesRouter.post("/courses/:id/chats/:chatId/messages", async (req, res) => {
  const courseId = req.params.id;
  const chatId = req.params.chatId;
  const content = typeof req.body?.content === "string" ? req.body.content.trim() : "";
  if (!content) throw new HttpError(400, "Type a question first.");
  if (content.length > MAX_QUESTION) throw new HttpError(400, `Questions can be up to ${MAX_QUESTION} characters.`);
  await requireCourse(courseId);
  await readChat(courseId, chatId); // 404 before we start streaming
  if (busy.has(chatId)) throw new HttpError(409, "Wait for the current answer to finish (or stop it) first.");
  busy.add(chatId);

  try {
    const now = new Date().toISOString();
    const userMsg: Message = { id: newId(), role: "user", content, createdAt: now };
    const history = await changeChat(courseId, chatId, (chat) => {
      const before = chat.messages.slice();
      chat.messages.push(userMsg);
      if (chat.title === NEW_CHAT_TITLE && !before.some((m) => m.role === "user")) chat.title = titleFrom(content);
      chat.updatedAt = now;
      return before;
    });

    // Only excerpts that fit in the prompt are sent, so only those may appear as sources.
    const chunks = fitExcerpts(await search(courseId, content));
    const sources: Source[] = chunks.map((c) => ({ fileName: c.fileName, location: c.location, chunkId: c.id }));

    startSse(res);
    const signal = clientGone(res);
    sendEvent(res, { type: "sources", sources });

    let answer = "";
    let failure: Error | null = null;
    try {
      await chatStream(answerMessages(history, content, chunks), (t) => {
        answer += t;
        sendEvent(res, { type: "token", text: t });
      }, { signal });
    } catch (err) {
      failure = err as Error;
    }

    // Save whatever arrived (also when the user pressed Stop), so the chat history matches the screen.
    const assistantId = newId();
    let savedId: string | undefined;
    if (answer.trim()) {
      try {
        await changeChat(courseId, chatId, (chat) => {
          // A "not covered" answer used none of the excerpts, so it keeps no sources.
          const used = isNotCovered(answer) ? [] : sources;
          chat.messages.push({ id: assistantId, role: "assistant", content: answer, sources: used, createdAt: new Date().toISOString() });
          chat.updatedAt = new Date().toISOString();
        });
        savedId = assistantId;
      } catch (err) {
        // The chat was deleted while answering: nothing to save into.
        if (!(err instanceof HttpError && err.status === 404)) throw err;
      }
    }
    if (!signal.aborted) {
      if (!failure && !answer.trim()) failure = new Error("The model sent an empty answer. Please try again.");
      if (failure) sendEvent(res, { type: "error", error: failure.message, ...(savedId ? { messageId: savedId } : {}) });
      else sendEvent(res, { type: "done", messageId: assistantId });
    }
    res.end();
  } finally {
    busy.delete(chatId);
  }
});
