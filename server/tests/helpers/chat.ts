// Small helpers for the Slice 3 chat tests (chats, questions, notes).
import { api, sse, type App } from "./app.ts";
import { upload } from "./upload.ts";

export async function newChat(app: App, courseId: string, title?: string): Promise<any> {
  const r = await api(app, "POST", `/api/courses/${courseId}/chats`, title === undefined ? {} : { title });
  if (r.status !== 201) throw new Error(`chat create failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

export const ask = (app: App, courseId: string, chatId: string, content: unknown, signal?: AbortSignal) =>
  sse(app, `/api/courses/${courseId}/chats/${chatId}/messages`, { content }, signal);

export const getChat = (app: App, courseId: string, chatId: string) =>
  api(app, "GET", `/api/courses/${courseId}/chats/${chatId}`);

/** Uploads a .txt note and returns its meta (throws if the upload fails). */
export async function addNote(app: App, courseId: string, name: string, text: string): Promise<any> {
  const r = await upload(app, courseId, name, text);
  if (r.status !== 201) throw new Error(`upload failed: ${r.status} ${JSON.stringify(r.data)}`);
  return r.data;
}

/** The last user message the fake model received (question + excerpts). */
export const lastPrompt = (call: { body: any } | undefined): string => String(call?.body?.messages?.at(-1)?.content ?? "");

/** Citation tags like [file.txt lines 1-3] found in a text. */
export const tagsIn = (text: string): string[] => text.match(/\[[^\]\n]+?\.(?:txt|md|pdf|docx|pptx) [^\]\n]+\]/g) ?? [];

/** A paragraph of about `len` chars that mentions `word` several times. */
export function para(word: string, n: number, len = 900): string {
  let s = `Paragraph ${n} about ${word}. `;
  while (s.length < len) s += `The ${word} topic number ${n} has detail ${s.length}. `;
  return s.slice(0, len);
}
