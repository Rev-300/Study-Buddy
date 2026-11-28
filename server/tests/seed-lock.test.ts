// Slice 6 round 2 break-it tests: the seed's lock (killed runs, stale locks), example-chat clean-up
// with custom questions, odd entries in the sample folder, and the shared cleanFileName().
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { api, SERVER_DIR } from "./helpers/app.ts";
import { waitFor } from "./helpers/fake-model.ts";
import { cleanFileName } from "../src/filenames.ts";
import { aiLabs, put, runSeed, setupSeed, teardownSeed, type SeedCtx } from "./helpers/seed.ts";

const MD = `# Intro\nBackpropagation sends the error backwards through the network.`;
const NOT_COVERED = "Your notes for this course don't cover that. Try uploading notes on it.";

let ctx: SeedCtx;
const lockFile = () => path.join(os.tmpdir(), `study-buddy-seed-${crypto.createHash("sha1").update(`${ctx.app.base}/api`).digest("hex").slice(0, 12)}.lock`);

before(async () => {
  ctx = await setupSeed();
  await put(ctx, { "a.md": MD });
});
after(async () => {
  fs.rmSync(lockFile(), { force: true });
  await teardownSeed(ctx);
});
beforeEach(async () => {
  fs.rmSync(lockFile(), { force: true }); // a failing test may leave one behind
  for (const c of (await api(ctx.app, "GET", "/api/courses")).data) await api(ctx.app, "DELETE", `/api/courses/${c.id}`);
  Object.assign(ctx.model.state, { models: 200, answer: "Backprop sends errors back [a.md §Intro].", quiz: "good" });
});

describe("seed lock", () => {
  test("a seed killed mid-run (Ctrl+C while the quiz is written) doesn't make the next run wait 15 minutes", async () => {
    ctx.model.state.quiz = { hang: true };
    const child = spawn(process.execPath, ["--import", "tsx", "scripts/seed-sample.ts"], {
      cwd: SERVER_DIR,
      env: { ...process.env, SEED_API: `${ctx.app.base}/api`, SEED_SAMPLE_DIR: ctx.sample, QWEN_BASE_URL: ctx.model.url },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout!.on("data", (d) => (out += d));
    assert.ok(await waitFor(() => out.includes("example quiz: writing"), 20_000), out);
    child.kill("SIGINT");
    await new Promise((r) => child.once("exit", r));
    ctx.model.state.quiz = "good";
    const t = Date.now();
    const r = await runSeed(ctx); // runSeed gives up after 60 s
    assert.equal(r.code, 0, `next run blocked by the dead run's lock (${Date.now() - t} ms):\n${r.out}`);
    assert.doesNotMatch(r.out, /Another seed is running/);
  });

  test("a lock older than 15 minutes is removed and the seed runs", async () => {
    fs.writeFileSync(lockFile(), "99999999");
    const old = new Date(Date.now() - 16 * 60_000);
    fs.utimesSync(lockFile(), old, old);
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.equal(fs.existsSync(lockFile()), false, "lock left behind after a clean run");
  });

  test("a failed run (no notes) releases the lock", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sb-seed-broken2-"));
    fs.writeFileSync(path.join(dir, "empty.md"), "");
    const r = await runSeed(ctx, { sample: dir });
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(r.code, 1, r.out);
    assert.equal(fs.existsSync(lockFile()), false);
  });
});

describe("example chat clean-up", () => {
  test("custom questions that weren't covered don't pile up either", async () => {
    ctx.model.state.answer = NOT_COVERED;
    await runSeed(ctx, { args: ["What is a transformer?"] });
    await runSeed(ctx, { args: ["What is attention?"] });
    await runSeed(ctx);
    const n = (await aiLabs(ctx.app))[0].chats.length;
    assert.ok(n <= 1, `three uncovered seed runs (two with custom questions) left ${n} example chats`);
  });

  test("a student's own longer chat is never deleted", async () => {
    await runSeed(ctx, { modelUrl: "http://127.0.0.1:1/v1" }); // course + notes only
    const id = (await aiLabs(ctx.app))[0].id;
    const chat = (await api(ctx.app, "POST", `/api/courses/${id}/chats`, {})).data;
    ctx.model.state.answer = NOT_COVERED;
    for (const q of ["Explain the key ideas in a.", "And more?"]) await fetch(`${ctx.app.base}/api/courses/${id}/chats/${chat.id}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: q }) }).then((r) => r.text());
    await runSeed(ctx);
    assert.ok((await aiLabs(ctx.app))[0].chats.some((c: any) => c.id === chat.id));
  });
});

describe("odd sample folder entries", () => {
  test("a broken shortcut (dangling symlink) is skipped, not fatal", async (t) => {
    const link = path.join(ctx.sample, "gone.pdf");
    try {
      fs.symlinkSync(path.join(ctx.sample, "missing-target.pdf"), link, "file");
    } catch {
      return t.skip("can't create symlinks here");
    }
    try {
      const r = await runSeed(ctx);
      assert.equal(r.code, 0, r.out);
      assert.deepEqual((await aiLabs(ctx.app))[0].notes, ["a.md"]);
    } finally {
      fs.rmSync(link, { force: true });
    }
  });
});

describe("cleanFileName (shared by upload route and seed)", () => {
  for (const [raw, want] of [
    ["..\\..\\evil.md", "evil.md"],
    ["C:\\fakepath\\notes.pdf", "notes.pdf"],
    ["a/b/c.md", "c.md"],
    ["week  2.md", "week 2.md"],
    ['bad<>:"|?*.md', "bad.md"],
  ]) {
    test(`${JSON.stringify(raw)} → ${JSON.stringify(want)}`, () => assert.equal(cleanFileName(raw), want));
  }
});
