// All calls to the server, plus the SSE stream reader.
import type { Course } from "./types";

export type StreamEvent =
  | { type: "sources"; sources: unknown[] }
  | { type: "token"; text: string }
  | { type: "done"; messageId: string }
  | { type: "error"; error: string };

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
