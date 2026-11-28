// Slice 6 break-it tests: llm.ts timeoutMs. For chat() (no streaming) timeoutMs is the limit for the
// whole reply; without it the idle default applies; chatStream keeps its idle behaviour.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const IDLE = 500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let server: http.Server;
let llm: typeof import("../src/llm.ts");

before(async () => {
  server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const last = String(JSON.parse(raw).messages.at(-1).content);
    const delay = Number(/delay:(\d+)/.exec(last)?.[1] ?? 0);
    if (last.includes("hang")) return; // no bytes ever
    if (last.includes("gaps")) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      for (let i = 0; i < 6; i++) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `w${i} ` } }] })}\n\n`);
        await sleep(300); // 1.8 s in total, every gap under the idle limit
      }
      return void res.end("data: [DONE]\n\n");
    }
    await sleep(delay);
    if (res.destroyed) return;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "late but fine" } }] }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  process.env.NODE_ENV = "test";
  process.env.QWEN_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  process.env.QWEN_MODEL = "fake-model";
  process.env.DATA_DIR = path.join(os.tmpdir(), "sb-llm-timeout-unused");
  process.env.LLM_IDLE_TIMEOUT_MS = String(IDLE);
  llm = await import("../src/llm.ts");
});
after(() => {
  server.closeAllConnections();
  server.close();
});

const msg = (content: string) => [{ role: "user" as const, content }];

describe("chat() timeoutMs", () => {
  test("a reply slower than the idle default is NOT cut when timeoutMs is longer", async () => {
    assert.equal(await llm.chat(msg("delay:1200"), { timeoutMs: 4000 }), "late but fine");
  });

  test("without timeoutMs the idle default still applies", async () => {
    const t = Date.now();
    await assert.rejects(llm.chat(msg("delay:1500")), /Model timed out/);
    assert.ok(Date.now() - t < 1400, `took ${Date.now() - t} ms`);
  });

  test("timeoutMs is a limit for the whole reply: a hang ends at about timeoutMs, not later", async () => {
    const t = Date.now();
    await assert.rejects(llm.chat(msg("hang"), { timeoutMs: 1000 }), /Model timed out \(no reply for 1 s\)/);
    const took = Date.now() - t;
    assert.ok(took >= 900 && took < 2500, `took ${took} ms`);
  });

  test("a caller abort still wins over a long timeoutMs", async () => {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(new Error("caller stopped")), 200);
    const t = Date.now();
    await assert.rejects(llm.chat(msg("hang"), { timeoutMs: 10_000, signal: ctrl.signal }), /caller stopped/);
    assert.ok(Date.now() - t < 1500);
  });
});

describe("chatStream() unchanged", () => {
  test("streams longer than the idle limit in total, as long as tokens keep coming", async () => {
    let got = "";
    const full = await llm.chatStream(msg("gaps"), (t) => (got += t));
    assert.equal(full.trim(), "w0 w1 w2 w3 w4 w5");
    assert.equal(got, full);
  });

  test("no bytes at all → idle timeout (default limit)", async () => {
    const t = Date.now();
    await assert.rejects(llm.chatStream(msg("hang"), () => {}), /Model timed out/);
    assert.ok(Date.now() - t < 1400, `took ${Date.now() - t} ms`);
  });
});
