// A fake OpenAI-compatible model server for tests. Never talks to the real model.
// The scenario is picked by the last user message: "scenario:<name>" (default: "hello").
import http from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";

export type Call = { body: any; scenario: string; aborted: boolean; closed: boolean };
type Ctx = { req: http.IncomingMessage; res: http.ServerResponse; call: Call };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

function sseHead(res: http.ServerResponse) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  res.flushHeaders();
}

/** Writes content deltas then [DONE]. */
async function stream(ctx: Ctx, pieces: string[], gapMs = 0) {
  sseHead(ctx.res);
  for (const p of pieces) {
    if (ctx.call.closed) return;
    ctx.res.write(delta(p));
    if (gapMs) await sleep(gapMs);
  }
  ctx.res.end("data: [DONE]\n\n");
}

/** Keeps the response open until the client goes away. */
async function holdOpen(ctx: Ctx, everyMs?: number, piece = "tick ") {
  while (!ctx.call.closed) {
    await sleep(everyMs ?? 50);
    if (everyMs && !ctx.call.closed) ctx.res.write(delta(piece));
  }
}

const scenarios: Record<string, (ctx: Ctx) => Promise<void> | void> = {
  hello: (ctx) => stream(ctx, ["Hel", "lo", " world"]),
  empty: (ctx) => stream(ctx, []),
  blank: (ctx) => stream(ctx, ["  ", "\n"]),
  "not-covered": (ctx) => stream(ctx, ["Your notes for this course ", "don't cover that.", " Try uploading notes on it."]),
  "not-covered-quoted": (ctx) => stream(ctx, ['"Your notes for this course don\'t cover that."', " Try uploading notes on it."]),
  "not-covered-curly": (ctx) => stream(ctx, ["Your notes for this course don’t cover that.", " Upload notes on it."]),
  "not-covered-heading": (ctx) => stream(ctx, ["### Your notes for this course don't cover that.", "\nUpload notes on it."]),
  "not-covered-bold":(ctx) => stream(ctx, ["**Your notes for this course don't cover that.**", " Upload notes on it."]),
  think: (ctx) => stream(ctx, ["<thi", "nk>SECRET plan", "</th", "ink>", "Answer"]),
  "think-only-close": (ctx) => stream(ctx, ["SECRET reasoning", "</think>", "Answer"]),
  "think-only-close-same-chunk": (ctx) => stream(ctx, ["SECRET reasoning</think>\n\nAnswer"]),
  "short-slow": (ctx) => stream(ctx, ["Hi! ", "How ", "can ", "I ", "help?"], 300),
  "json-orphan": (ctx) => {
    ctx.res.writeHead(200, { "Content-Type": "application/json" });
    ctx.res.end(JSON.stringify({ choices: [{ message: { content: 'SECRET plan</think>\n{"ok":true}' } }] }));
  },
  reasoning: (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "SECRET" } }] })}\n\n`);
    ctx.res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "more SECRET", content: "" } }] })}\n\n`);
    ctx.res.write(delta("Visible"));
    ctx.res.end("data: [DONE]\n\n");
  },
  http500: (ctx) => {
    ctx.res.writeHead(500, { "Content-Type": "text/plain" });
    ctx.res.end("boom: model crashed");
  },
  "stream-error": async (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(delta("partial "));
    ctx.res.write(`data: ${JSON.stringify({ error: { message: "model overloaded" } })}\n\n`);
    await holdOpen(ctx, 100);
  },
  garbage: async (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(delta("ok "));
    ctx.res.write("data: this is not json {\n\n");
    await holdOpen(ctx, 100);
  },
  "split-json": async (ctx) => {
    sseHead(ctx.res);
    const line = Buffer.from(delta("café ☕ ok"));
    const cut = line.indexOf(Buffer.from("é")) + 1; // split inside the 2-byte "é"
    ctx.res.write(line.subarray(0, cut));
    await sleep(80);
    ctx.res.write(line.subarray(cut));
    ctx.res.end("data: [DONE]\n\n");
  },
  crlf: (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(": keep-alive comment\r\n\r\n");
    ctx.res.write(delta("A").replace(/\n/g, "\r\n"));
    ctx.res.write("event: message\r\n" + delta("B").replace(/\n/g, "\r\n"));
    ctx.res.end("data: [DONE]\r\n\r\n");
  },
  "no-done": (ctx) => {
    sseHead(ctx.res);
    ctx.res.end(delta("Ended"));
  },
  "cut-off": async (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(delta("Half "));
    await sleep(50);
    ctx.res.socket?.destroy();
  },
  hang: (ctx) => holdOpen(ctx), // headers never sent, no bytes at all
  "hang-after-headers": async (ctx) => {
    sseHead(ctx.res);
    ctx.res.write(delta("first "));
    await holdOpen(ctx);
  },
  slow: (ctx) => holdOpen(ctx, 100, "tok "), // tokens forever, until the client leaves
  "slow-finite": (ctx) => stream(ctx, Array.from({ length: 8 }, (_, i) => `w${i} `), 300),
  "json-reply": (ctx) => {
    ctx.res.writeHead(200, { "Content-Type": "application/json" });
    ctx.res.end(
      JSON.stringify({
        choices: [{ message: { content: "<think>SECRET</think>\n{\"ok\":true}", reasoning_content: "SECRET2" } }],
      }),
    );
  },
};

export async function startFakeModel() {
  const calls: Call[] = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: any = {};
    try {
      body = JSON.parse(raw);
    } catch {}
    const last = String(body.messages?.at?.(-1)?.content ?? "");
    const scenario = /scenario:([\w-]+)/.exec(last)?.[1] ?? "hello";
    const call: Call = { body, scenario, aborted: false, closed: false };
    calls.push(call);
    res.on("close", () => {
      call.closed = true;
      call.aborted = !res.writableFinished;
    });
    const run = scenarios[scenario] ?? scenarios.hello;
    try {
      await run({ req, res, call });
    } catch {
      res.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    calls,
    /** Latest call for a scenario. */
    last: (scenario: string) => calls.filter((c) => c.scenario === scenario).at(-1),
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

/** Polls until fn() is true or the time runs out. */
export async function waitFor(fn: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(25);
  }
  return fn();
}
