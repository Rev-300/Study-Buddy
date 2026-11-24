// Quiz test helpers: a fake OpenAI-compatible model whose reply is decided per test by a
// handler (reads the excerpt tags out of the quiz prompt), plus small setup/poll helpers.
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { api, startApp, type App } from "./app.ts";
import { newCourse, upload } from "./upload.ts";

export type QCall = { kind: "quiz" | "grade" | "other"; messages: { role: string; content: string }[]; user: string; retry: boolean };
/** A reply: text content, an HTTP error, a hang (never answers), or raw (non-JSON) body. */
export type QReply = string | { status: number; body?: string } | { hang: true } | { raw: string };
export type Handler = (call: QCall, n: number) => QReply | Promise<QReply>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startQuizModel() {
  const calls: QCall[] = [];
  const state = { handler: ((c: QCall) => (c.kind === "quiz" ? goodQuiz(c) : c.kind === "grade" ? grader(c) : "hi")) as Handler, delayMs: 0 };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: any = {};
    try {
      body = JSON.parse(raw);
    } catch {}
    const messages = (body.messages ?? []) as QCall["messages"];
    const sys = messages[0]?.content ?? "";
    const retry = messages.length > 2 && /Return only valid JSON/.test(messages.at(-1)!.content);
    const user = messages[1]?.content ?? "";
    const kind = /write exam questions/i.test(sys) ? "quiz" : /grade a student/i.test(sys) ? "grade" : "other";
    const call: QCall = { kind, messages, user, retry };
    calls.push(call);
    if (state.delayMs) await sleep(state.delayMs);
    let reply: QReply;
    try {
      reply = await state.handler(call, calls.filter((c) => c.kind === kind).length);
    } catch {
      return void res.destroy();
    }
    if (typeof reply === "string") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
    }
    if ("hang" in reply) return; // never answers; the server's idle timeout must fire
    if ("raw" in reply) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(reply.raw);
    }
    res.writeHead(reply.status, { "Content-Type": "text/plain" });
    res.end(reply.body ?? "error");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    calls,
    state,
    use(h: Handler) {
      state.handler = h;
    },
    reset() {
      calls.length = 0;
      state.delayMs = 0;
      state.handler = (c) => (c.kind === "quiz" ? goodQuiz(c) : c.kind === "grade" ? grader(c) : "hi");
    },
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
export type QuizModel = Awaited<ReturnType<typeof startQuizModel>>;

/** Tags shown above each excerpt in a quiz prompt, e.g. "[bio.md §Cells]". */
export function tagsIn(user: string): string[] {
  const body = user.split("note excerpts:\n\n")[1] ?? "";
  return body.split("\n\n---\n\n").map((b) => b.split("\n")[0]).filter((t) => t.startsWith("["));
}

/** How many mc / short questions the prompt asks for. */
export function wanted(user: string): { mc: number; short: number } {
  const mc = Number(/(\d+) multiple-choice/.exec(user)?.[1] ?? 0);
  const short = Number(/(\d+) short-answer/.exec(user)?.[1] ?? 0);
  return { mc, short };
}

let seq = 0;
export const mcQ = (tag: string, extra: Record<string, unknown> = {}) => ({
  type: "mc", question: `MC question ${++seq} about ${tag}?`, choices: [`right ${seq}`, `wrong a${seq}`, `wrong b${seq}`, `wrong c${seq}`],
  answerIndex: 0, explanation: `Because notes say right ${seq}.`, sourceTag: tag, ...extra,
});
export const shortQ = (tag: string, extra: Record<string, unknown> = {}) => ({
  type: "short", question: `Short question ${++seq} about ${tag}?`, answer: `model answer ${seq}`, explanation: "From the notes.", sourceTag: tag, ...extra,
});

/** A valid reply with exactly what the prompt asked for. */
export function goodQuiz(c: QCall): string {
  const tags = tagsIn(c.user);
  const { mc, short } = wanted(c.user);
  const qs = [...Array.from({ length: mc }, (_, i) => mcQ(tags[i % tags.length])), ...Array.from({ length: short }, (_, i) => shortQ(tags[i % tags.length]))];
  return JSON.stringify({ questions: qs });
}

/** Grader: "RIGHT" in the student answer → correct, "HALF" → partial, anything else → wrong. */
export function grader(c: QCall): string {
  const items = c.user.split("\n\n---\n\n").map((b) => ({ id: /^id: (\S+)/m.exec(b)?.[1], student: /Student answer: ([\s\S]*)$/m.exec(b)?.[1] ?? "" }));
  const grades = items.map((i) => ({ id: i.id, verdict: /RIGHT/.test(i.student) ? "correct" : /HALF/.test(i.student) ? "partial" : "wrong", feedback: `fb ${i.id}` }));
  return JSON.stringify({ grades });
}

export const NOTES_MD = Array.from({ length: 12 }, (_, i) => `# Topic ${i + 1}\nFact number ${i + 1}: the mitochondria variant ${i + 1} makes energy for cell type ${i + 1}. ${"Detail ".repeat(20)}`).join("\n\n");

export type Ctx = { app: App; model: QuizModel; courseId: string; noteId: string };

export async function setup(opts: { idleMs?: number } = {}): Promise<Ctx> {
  const model = await startQuizModel();
  const app = await startApp({ modelUrl: model.url, idleMs: opts.idleMs ?? 1500 });
  const courseId = await newCourse(app, "Quiz course");
  const up = await upload(app, courseId, "bio.md", NOTES_MD);
  if (up.status !== 201 && up.status !== 200) throw new Error(`upload failed ${up.status} ${JSON.stringify(up.data)}`);
  return { app, model, courseId, noteId: up.data.id ?? up.data.note?.id };
}

export async function teardown(ctx: Ctx) {
  await ctx.app.stop();
  await ctx.model.close();
  await fs.rm(ctx.app.dataDir, { recursive: true, force: true });
}

export const qurl = (ctx: Ctx, quizId = "", courseId = ctx.courseId) => `/api/courses/${courseId}/quizzes${quizId ? `/${quizId}` : ""}`;

/** Polls GET until the quiz is no longer "generating". */
export async function waitQuiz(ctx: Ctx, quizId: string, ms = 15_000, courseId = ctx.courseId) {
  const end = Date.now() + ms;
  for (;;) {
    const r = await api(ctx.app, "GET", qurl(ctx, quizId, courseId));
    if (r.status !== 200 || r.data.status !== "generating" || Date.now() > end) return r;
    await sleep(40);
  }
}

/** Creates a quiz and waits for it to finish writing. */
export async function makeQuiz(ctx: Ctx, body: Record<string, unknown> = { mc: 5, short: 0 }) {
  const created = await api(ctx.app, "POST", qurl(ctx), body);
  if (created.status !== 202) throw new Error(`create failed ${created.status} ${JSON.stringify(created.data)}`);
  const done = await waitQuiz(ctx, created.data.id);
  return { id: created.data.id as string, created, quiz: done.data };
}

/** The full saved quiz file (with answers), read straight from the temp data folder. */
export async function quizOnDisk(ctx: Ctx, quizId: string, courseId = ctx.courseId) {
  const file = `${ctx.app.dataDir}/courses/${courseId}/quizzes/${quizId}.json`;
  return JSON.parse(await fs.readFile(file, "utf8"));
}

export const answer = (ctx: Ctx, quizId: string, body: unknown) => api(ctx.app, "PUT", `${qurl(ctx, quizId)}/responses`, body);
export const submit = (ctx: Ctx, quizId: string) => api(ctx.app, "POST", `${qurl(ctx, quizId)}/submit`);
