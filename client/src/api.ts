// All calls to the server, plus the SSE stream reader.
import type { Chat, ChatMeta, Course, Location, NoteMeta, Quiz, QuizMeta, QuizResponse } from "./types";

export type StreamEvent =
  | { type: "sources"; sources: unknown[] }
  | { type: "token"; text: string }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string; messageId?: string };

async function errorFrom(res: Response): Promise<Error> {
  try {
    const data = (await res.json()) as { error?: string };
    return new Error(data.error ?? `Request failed (${res.status})`);
  } catch {
    return new Error(`Request failed (${res.status})`);
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      ...init,
      headers: init.body ? { "Content-Type": "application/json", ...init.headers } : init.headers,
    });
  } catch {
    throw new Error("Can't reach the Study Buddy server. Is `npm run dev` running?");
  }
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

/**
 * POSTs JSON and reads the SSE reply (EventSource only supports GET).
 * Calls onEvent for each event. Resolves when the stream ends.
 */
export async function streamPost(
  path: string,
  body: unknown,
  onEvent: (e: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (signal?.aborted) return;
    throw new Error("Can't reach the Study Buddy server. Is `npm run dev` running?");
  }
  if (!res.ok || !res.body) throw await errorFrom(res);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += value;
      const parts = pending.split("\n\n");
      pending = parts.pop() ?? "";
      for (const part of parts) {
        const line = part.split("\n").find((l) => l.startsWith("data:"));
        if (line) onEvent(JSON.parse(line.slice(5).trim()) as StreamEvent);
      }
    }
  } catch (err) {
    if (signal?.aborted) return;
    throw err;
  }
}

export type Health = { ok: boolean; model: string };
export const getHealth = () => request<Health>("/health");

// ---- Courses (Slice 1)

const json = (body: unknown) => JSON.stringify(body);

export const listCourses = () => request<Course[]>("/courses");
export const createCourse = (name: string) => request<Course>("/courses", { method: "POST", body: json({ name }) });
export const renameCourse = (id: string, name: string) =>
  request<Course>(`/courses/${id}`, { method: "PATCH", body: json({ name }) });
export const deleteCourse = (id: string) => request<{ ok: true }>(`/courses/${id}`, { method: "DELETE" });

// ---- Notes (Slice 2)
export const MAX_UPLOAD_MB = 25;
export const ACCEPTED_TYPES = [".pdf", ".txt", ".md", ".docx", ".pptx"];

export const listNotes = (courseId: string) => request<NoteMeta[]>(`/courses/${courseId}/notes`);
export const deleteNote = (courseId: string, noteId: string) =>
  request<{ ok: true }>(`/courses/${courseId}/notes/${noteId}`, { method: "DELETE" });

/** Uploads one file. Uses XHR because fetch can't report upload progress. onProgress gets 0–1. */
export function uploadNote(courseId: string, file: File, onProgress?: (fraction: number) => void): Promise<NoteMeta> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/courses/${courseId}/notes`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data: { error?: string } & Partial<NoteMeta> = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as NoteMeta);
      else reject(new Error(data.error ?? `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Can't reach the Study Buddy server. Is `npm run dev` running?"));
    const form = new FormData();
    form.append("file", file);
    xhr.send(form);
  });
}

// ---- Chats (Slice 3)
export const listChats = (courseId: string) => request<ChatMeta[]>(`/courses/${courseId}/chats`);
export const createChat = (courseId: string) =>
  request<Chat>(`/courses/${courseId}/chats`, { method: "POST", body: json({}) });
export const getChat = (courseId: string, chatId: string) => request<Chat>(`/courses/${courseId}/chats/${chatId}`);
export const renameChat = (courseId: string, chatId: string, title: string) =>
  request<ChatMeta>(`/courses/${courseId}/chats/${chatId}`, { method: "PATCH", body: json({ title }) });
export const deleteChat = (courseId: string, chatId: string) =>
  request<{ ok: true }>(`/courses/${courseId}/chats/${chatId}`, { method: "DELETE" });

export type Excerpt = { fileName: string; location: Location; text: string };
export const getExcerpt = (courseId: string, chunkId: string) => request<Excerpt>(`/courses/${courseId}/chunks/${chunkId}`);

/** Same tag format as the server's citeTag: [lecture3.pdf p.12], [deck.pptx slide 3], [doc.docx §Intro]. */
export function citeTag(fileName: string, loc: Location): string {
  const where =
    loc.kind === "page" ? `p.${loc.value}` : loc.kind === "slide" ? `slide ${loc.value}` : loc.kind === "lines" ? `lines ${loc.value}` : `§${loc.value}`;
  return `[${fileName} ${where}]`;
}

export const NOT_COVERED = "Your notes for this course don't cover that.";
/** Same as the server: the "not covered" reply, even wrapped in quotes or bold. */
export const isNotCovered = (answer: string) => answer.replace(/[‘’]/g, "'").replace(/^[\s"'“”*_>#]+/, "").startsWith(NOT_COVERED);

// ---- Quizzes (Slice 4)
export const MAX_QUESTIONS = 20;
const quizzes = (courseId: string) => `/courses/${courseId}/quizzes`;
export const listQuizzes = (courseId: string) => request<QuizMeta[]>(quizzes(courseId));
export const createQuiz = (courseId: string, mc: number, short: number, noteIds: string[]) =>
  request<QuizMeta>(quizzes(courseId), { method: "POST", body: json({ mc, short, noteIds }) });
export const getQuiz = (courseId: string, quizId: string) => request<Quiz>(`${quizzes(courseId)}/${quizId}`);
export const saveResponse = (courseId: string, quizId: string, r: QuizResponse) =>
  request<QuizResponse>(`${quizzes(courseId)}/${quizId}/responses`, { method: "PUT", body: json(r) });
export const submitQuiz = (courseId: string, quizId: string) =>
  request<Quiz>(`${quizzes(courseId)}/${quizId}/submit`, { method: "POST", body: json({}) });
export const retakeQuiz = (courseId: string, quizId: string) =>
  request<Quiz>(`${quizzes(courseId)}/${quizId}/retake`, { method: "POST", body: json({}) });
export const renameQuiz = (courseId: string, quizId: string, name: string) =>
  request<QuizMeta>(`${quizzes(courseId)}/${quizId}`, { method: "PATCH", body: json({ name }) });
export const deleteQuiz = (courseId: string, quizId: string) =>
  request<{ ok: true }>(`${quizzes(courseId)}/${quizId}`, { method: "DELETE" });
