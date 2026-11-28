// Seed-script test helpers: a fake model that answers chat (SSE), quiz (JSON) and GET /models,
// a test app + temp sample folder, and runSeed() which runs scripts/seed-sample.ts against them.
// Never touches server/data, the real app or the real model.
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { api, makeTempDir, SERVER_DIR, startApp, type App } from "./app.ts";
import { goodQuiz, type QCall } from "./quiz.ts";

export type Reply = string | { status: number } | { hang: true };
export type ModelState = { models: number; answer: Reply; quiz: Reply | "good"; chatCalls: number; quizCalls: number; modelsCalls: number };

const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

export async function startSeedModel() {
  const state: ModelState = { models: 200, answer: "Backprop sends errors backwards [a.md §Intro].", quiz: "good", chatCalls: 0, quizCalls: 0, modelsCalls: 0 };
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    if (req.method === "GET" && req.url?.endsWith("/models")) {
      state.modelsCalls++;
      res.writeHead(state.models, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ data: [{ id: "fake-model" }] }));
    }
    let body: any = {};
    try {
      body = JSON.parse(raw);
    } catch {}
    const messages = body.messages ?? [];
    const isQuiz = /write exam questions/i.test(messages[0]?.content ?? "");
    const reply: Reply = isQuiz ? (state.quiz === "good" ? goodQuiz({ kind: "quiz", messages, user: messages[1]?.content ?? "", retry: false } as QCall) : state.quiz) : state.answer;
    if (isQuiz) state.quizCalls++;
    else state.chatCalls++;
    if (typeof reply !== "string") {
      if ("hang" in reply) return;
      res.writeHead(reply.status, { "Content-Type": "text/plain" });
      return void res.end("fake model error");
    }
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(delta(reply));
      return void res.end("data: [DONE]\n\n");
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    state,
    close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}

export type SeedCtx = { app: App; model: Awaited<ReturnType<typeof startSeedModel>>; sample: string };

export async function setupSeed(): Promise<SeedCtx> {
  const model = await startSeedModel();
  const app = await startApp({ modelUrl: model.url });
  const sample = await makeTempDir("sb-seed-sample-");
  return { app, model, sample };
}

export async function teardownSeed(ctx: SeedCtx) {
  await ctx.app.stop();
  await ctx.model.close();
  await fs.rm(ctx.app.dataDir, { recursive: true, force: true });
  await fs.rm(ctx.sample, { recursive: true, force: true });
}

/** Writes files into the sample folder. */
export async function put(ctx: SeedCtx, files: Record<string, string | Buffer>) {
  for (const [name, data] of Object.entries(files)) await fs.writeFile(path.join(ctx.sample, name), data);
}

export type SeedRun = { code: number | null; out: string };

/** Runs the seed script. `api` / `sample` / `modelUrl` default to the test app, temp folder and fake model. */
export async function runSeed(ctx: Partial<SeedCtx>, o: { args?: string[]; api?: string; sample?: string; modelUrl?: string } = {}): Promise<SeedRun> {
  const apiUrl = o.api ?? `${ctx.app!.base}/api`;
  const child = spawn(process.execPath, ["--import", "tsx", "scripts/seed-sample.ts", ...(o.args ?? [])], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      SEED_API: apiUrl,
      PORT: new URL(apiUrl).port || "1", // belt and braces: never the real app's port
      SEED_SAMPLE_DIR: o.sample ?? ctx.sample!,
      QWEN_BASE_URL: o.modelUrl ?? ctx.model!.url,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  const timer = setTimeout(() => child.kill(), 60_000);
  const [code] = (await once(child, "exit")) as [number | null];
  clearTimeout(timer);
  return { code, out };
}

/** The whole state of the test app: courses with their notes, chats (full) and quizzes. */
export async function snapshot(app: App) {
  const courses = (await api(app, "GET", "/api/courses")).data as { id: string; name: string }[];
  const out = [];
  for (const c of courses) {
    const notes = (await api(app, "GET", `/api/courses/${c.id}/notes`)).data as { fileName: string }[];
    const metas = (await api(app, "GET", `/api/courses/${c.id}/chats`)).data as { id: string }[];
    const chats = [];
    for (const m of metas) chats.push((await api(app, "GET", `/api/courses/${c.id}/chats/${m.id}`)).data);
    const quizzes = (await api(app, "GET", `/api/courses/${c.id}/quizzes`)).data as { id: string; status: string }[];
    out.push({ ...c, notes: notes.map((n) => n.fileName).sort(), chats, quizzes });
  }
  return out;
}

export const aiLabs = async (app: App) => (await snapshot(app)).filter((c) => c.name === "AI Lab");
export const answered = (chat: any) => chat.messages.some((m: any) => m.role === "assistant" && m.content);
