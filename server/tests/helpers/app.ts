// Starts the real server (src/index.ts) in a child process with a temp data folder
// and a fake model URL. Never uses server/data or the real model.
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const REAL_DATA = path.join(SERVER_DIR, "data");

export async function makeTempDir(prefix = "sb-test-"): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function freePort(): Promise<number> {
  const srv = net.createServer().listen(0, "127.0.0.1");
  await once(srv, "listening");
  const port = (srv.address() as net.AddressInfo).port;
  await new Promise((r) => srv.close(r));
  return port;
}

export type App = {
  base: string;
  dataDir: string;
  logs: () => string;
  alive: () => boolean;
  stop: () => Promise<void>;
};

export async function startApp(opts: { modelUrl: string; dataDir?: string; idleMs?: number }): Promise<App> {
  const dataDir = opts.dataDir ?? (await makeTempDir());
  if (path.resolve(dataDir).startsWith(REAL_DATA)) throw new Error("Tests must never use server/data");
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: SERVER_DIR,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      QWEN_BASE_URL: opts.modelUrl,
      QWEN_MODEL: "fake-model",
      DATA_DIR: dataDir,
      LLM_IDLE_TIMEOUT_MS: String(opts.idleMs ?? 1500),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let exited = false;
  child.stdout!.on("data", (d) => (out += d));
  child.stderr!.on("data", (d) => (out += d));
  child.on("exit", () => (exited = true));

  const deadline = Date.now() + 30_000;
  while (!out.includes("Study Buddy server on")) {
    if (exited || Date.now() > deadline) throw new Error(`Server did not start:\n${out}`);
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    base: `http://127.0.0.1:${port}`,
    dataDir,
    logs: () => out,
    alive: () => !exited,
    stop: async () => {
      if (!exited) {
        child.kill();
        await once(child, "exit");
      }
    },
  };
}

/** fetch + JSON helper. Returns status, headers and parsed body (or raw text). */
export async function api(app: App, method: string, url: string, body?: unknown, raw?: string) {
  const init: RequestInit = { method, headers: {} };
  if (raw !== undefined) {
    init.body = raw;
    init.headers = { "Content-Type": "application/json" };
  } else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { "Content-Type": "application/json" };
  }
  const res = await fetch(app.base + url, init);
  const text = await res.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, data };
}

export type SseEvent = { type: string; [k: string]: any };

/** POSTs and reads the whole SSE reply. */
export async function sse(app: App, url: string, body: unknown, signal?: AbortSignal) {
  const res = await fetch(app.base + url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const raw = await res.text();
  return { res, raw, events: parseSse(raw) };
}

export function parseSse(raw: string): SseEvent[] {
  return raw
    .split("\n\n")
    .filter((b) => b.trim())
    .map((b) => JSON.parse(b.replace(/^data: /, "")) as SseEvent);
}

export const tokensOf = (events: SseEvent[]) =>
  events.filter((e) => e.type === "token").map((e) => e.text).join("");
