// Chats CRUD (one JSON file per chat in data/courses/<id>/chats/) + excerpt lookup for citations.
import fs from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import { HttpError } from "../errors.js";
import { courseDir, courseLockKey, isId, newId, readJson, removeDir, updateJson, withLock, writeJson } from "../storage.js";
import type { Chat, ChatMeta } from "../types.js";
import { getCourse } from "./courses.js";
import { listNotes } from "./notes.js";

export const chatsRouter = Router();

export const NEW_CHAT_TITLE = "New chat";
const MAX_TITLE = 80;

export const chatsDir = (courseId: string) => path.join(courseDir(courseId), "chats");
export const chatFile = (courseId: string, chatId: string) => path.join(chatsDir(courseId), `${chatId}.json`);

export async function requireCourse(courseId: string) {
  const course = await getCourse(courseId);
  if (!course) throw new HttpError(404, "Course not found");
  return course;
}

/** Reads a chat, or throws 404. Validates ids before they touch a path. */
export async function readChat(courseId: string, chatId: string): Promise<Chat> {
  if (!isId(chatId)) throw new HttpError(404, "Chat not found");
  let chat: Chat | null;
  try {
    chat = await readJson<Chat | null>(chatFile(courseId, chatId), null);
  } catch (err) {
    if (err instanceof SyntaxError) throw new HttpError(500, "This chat's file is damaged. You can delete the chat.");
    throw err;
  }
  if (!chat || !Array.isArray(chat.messages)) throw new HttpError(404, "Chat not found");
  return chat;
}

/**
 * Locked read-change-save of one chat file. Runs under the course lock too, with a course
 * re-check, so a course deleted meanwhile can't get its chat file written back.
 */
export function changeChat<R>(courseId: string, chatId: string, change: (chat: Chat) => R): Promise<R> {
  return withLock(courseLockKey(courseId), async () => {
    await requireCourse(courseId);
    return updateJson(chatFile(courseId, chatId), () => readChat(courseId, chatId), change);
  });
}

const toMeta = ({ messages: _m, ...meta }: Chat): ChatMeta => meta;

function cleanTitle(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) throw new HttpError(400, "Chat title is required");
  const title = raw.trim().replace(/\s+/g, " ");
  if (Array.from(title).length > MAX_TITLE) throw new HttpError(400, `Chat title must be ${MAX_TITLE} characters or less`);
  return title;
}

chatsRouter.get("/courses/:id/chats", async (req, res) => {
  await requireCourse(req.params.id);
  let files: string[] = [];
  try {
    files = (await fs.readdir(chatsDir(req.params.id))).filter((f) => /^[0-9a-f-]{36}\.json$/i.test(f));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const chats: ChatMeta[] = [];
  for (const f of files) {
    try {
      chats.push(toMeta(await readChat(req.params.id, f.slice(0, -5))));
    } catch {
      console.warn(`Skipping unreadable chat file ${f}`);
    }
  }
  res.json(chats.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
});

chatsRouter.post("/courses/:id/chats", async (req, res) => {
  await requireCourse(req.params.id);
  const title = req.body?.title === undefined ? NEW_CHAT_TITLE : cleanTitle(req.body.title);
  const now = new Date().toISOString();
  const chat: Chat = { id: newId(), courseId: req.params.id, title, createdAt: now, updatedAt: now, messages: [] };
  // Under the course lock: a course being deleted can't get its chats folder recreated.
  await withLock(courseLockKey(chat.courseId), async () => {
    await requireCourse(chat.courseId);
    await writeJson(chatFile(chat.courseId, chat.id), chat);
  });
  res.status(201).json(chat);
});

chatsRouter.get("/courses/:id/chats/:chatId", async (req, res) => {
  await requireCourse(req.params.id);
  res.json(await readChat(req.params.id, req.params.chatId));
});

chatsRouter.patch("/courses/:id/chats/:chatId", async (req, res) => {
  await requireCourse(req.params.id);
  const title = cleanTitle(req.body?.title);
  const chat = await changeChat(req.params.id, req.params.chatId, (c) => {
    c.title = title;
    c.updatedAt = new Date().toISOString();
    return c;
  });
  res.json(toMeta(chat));
});

chatsRouter.delete("/courses/:id/chats/:chatId", async (req, res) => {
  await requireCourse(req.params.id);
  if (!isId(req.params.chatId)) throw new HttpError(404, "Chat not found");
  const file = chatFile(req.params.id, req.params.chatId);
  // Same lock as saving messages, so a question being saved can't write the chat back after this.
  await withLock(file, async () => {
    try {
      await fs.access(file);
    } catch {
      throw new HttpError(404, "Chat not found");
    }
    await removeDir(file); // works even if the file is damaged
  });
  res.json({ ok: true });
});

/** The note excerpt behind a citation chip. */
chatsRouter.get("/courses/:id/chunks/:chunkId", async (req, res) => {
  await requireCourse(req.params.id);
  if (!isId(req.params.chunkId)) throw new HttpError(404, "Excerpt not found");
  for (const note of await listNotes(req.params.id)) {
    const chunk = note.chunks.find((c) => c.id === req.params.chunkId);
    if (chunk) return void res.json({ fileName: chunk.fileName, location: chunk.location, text: chunk.text });
  }
  throw new HttpError(404, "This excerpt is no longer available (the note may have been removed).");
});
