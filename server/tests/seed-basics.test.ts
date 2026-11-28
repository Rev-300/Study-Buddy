// Slice 6 break-it tests: the seed script (scripts/seed-sample.ts) against a TEST server,
// a temp sample folder and a fake model. Never the real app, server/data or the real model.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, makeTempDir } from "./helpers/app.ts";
import { makeDocx, makePdf, para } from "./helpers/upload.ts";
import { aiLabs, answered, put, runSeed, setupSeed, snapshot, teardownSeed, type SeedCtx } from "./helpers/seed.ts";

const MD = `# Intro\nBackpropagation sends the error backwards through the network.\n\n# Layers\nA neural network has layers of neurons.`;
const TXT = "Gradient descent lowers the loss step by step. The learning rate sets the step size.";

describe("seed: nothing to seed", () => {
  let ctx: SeedCtx;
  before(async () => (ctx = await setupSeed()));
  after(() => teardownSeed(ctx));

  test("app not running → exit 1 with a clear message, nothing else tried", async () => {
    const r = await runSeed(ctx, { api: "http://127.0.0.1:1/api" });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /Can't reach the app/);
    assert.equal(ctx.model.state.modelsCalls, 0);
  });

  test("sample folder missing → exit 1, no course created", async () => {
    const r = await runSeed(ctx, { sample: path.join(ctx.sample, "does-not-exist") });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /No note files/);
    assert.equal((await snapshot(ctx.app)).length, 0);
  });

  test("empty folder, or only README.md / readme.MD → exit 1, no course created", async () => {
    assert.equal((await runSeed(ctx)).code, 1);
    await put(ctx, { "README.md": "# readme" });
    const r = await runSeed(ctx);
    assert.equal(r.code, 1, r.out);
    await fs.rm(path.join(ctx.sample, "README.md"));
    await put(ctx, { "readme.MD": "# readme" });
    assert.equal((await runSeed(ctx)).code, 1);
    assert.equal((await snapshot(ctx.app)).length, 0);
  });

  test("only unsupported files (xlsx, exe, no extension) → exit 1, no course", async () => {
    const dir = await makeTempDir("sb-seed-odd-");
    for (const f of ["sheet.xlsx", "virus.exe", "NOEXT"]) await fs.writeFile(path.join(dir, f), "x");
    const r = await runSeed(ctx, { sample: dir });
    await fs.rm(dir, { recursive: true, force: true });
    assert.equal(r.code, 1, r.out);
    assert.equal((await snapshot(ctx.app)).length, 0);
  });
});

describe("seed: happy path and idempotence", () => {
  let ctx: SeedCtx;
  before(async () => {
    ctx = await setupSeed();
    await put(ctx, { "a.md": MD, "B.TXT": TXT, "Lecture 1.PDF": makePdf(["Neural networks learn weights.", "Loss functions measure error."]), "README.md": "ignore me" });
  });
  after(() => teardownSeed(ctx));

  test("first run: one AI Lab course, every note (uppercase extensions too), one answered chat, one ready quiz", async () => {
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    const [lab, ...more] = await aiLabs(ctx.app);
    assert.equal(more.length, 0);
    assert.deepEqual(lab.notes, ["B.TXT", "Lecture 1.PDF", "a.md"]);
    assert.equal(lab.chats.length, 1);
    assert.ok(answered(lab.chats[0]), JSON.stringify(lab.chats[0]));
    assert.equal(lab.quizzes.length, 1);
    const quiz = (await api(ctx.app, "GET", `/api/courses/${lab.id}/quizzes/${lab.quizzes[0].id}`)).data;
    assert.equal(quiz.status, "ready", r.out);
    assert.equal(quiz.questions.length, 5);
    assert.match(r.out, /Done\./);
  });

  test("second run: no duplicate course, notes, chat or quiz; model not asked again", async () => {
    const before = { chat: ctx.model.state.chatCalls, quiz: ctx.model.state.quizCalls };
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    const labs = await aiLabs(ctx.app);
    assert.equal(labs.length, 1);
    assert.deepEqual(labs[0].notes, ["B.TXT", "Lecture 1.PDF", "a.md"]);
    assert.equal(labs[0].chats.length, 1);
    assert.equal(labs[0].quizzes.length, 1);
    assert.equal(ctx.model.state.chatCalls, before.chat);
    assert.equal(ctx.model.state.quizCalls, before.quiz);
    assert.match(r.out, /already there/);
    assert.doesNotMatch(r.out, /^\s*!/m, "no upload errors on a re-run");
  });

  test("a new file added later is uploaded on the next run, others skipped", async () => {
    await put(ctx, { "new.md": "# New\nDropout turns off random neurons while training." });
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual((await aiLabs(ctx.app))[0].notes, ["B.TXT", "Lecture 1.PDF", "a.md", "new.md"]);
  });

  test("a file whose name the server cleans up (double space) is not re-uploaded or reported as an error on re-run", async () => {
    await put(ctx, { "week  2.md": "# Week 2\nConvolutions slide a filter over an image." });
    await runSeed(ctx);
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /^\s*!/m, `re-run reported an error for an already-seeded file:\n${r.out}`);
  });
});

describe("seed: bad files mixed with good ones", () => {
  let ctx: SeedCtx;
  before(async () => (ctx = await setupSeed()));
  after(() => teardownSeed(ctx));

  test("broken PDF/DOCX/PPTX, empty and unsupported files don't stop the good ones", async () => {
    await put(ctx, {
      "good.md": MD,
      "broken.pdf": "%PDF-1.4 not really",
      "broken.docx": "PK not a zip",
      "broken.pptx": Buffer.from([0, 1, 2, 3]),
      "empty.txt": "",
      "sheet.xlsx": "x",
      "real.docx": await makeDocx(para("Activation functions add non-linearity.")),
    });
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    const [lab] = await aiLabs(ctx.app);
    assert.deepEqual(lab.notes, ["good.md", "real.docx"]);
    for (const f of ["broken.pdf", "broken.docx", "broken.pptx", "empty.txt"]) assert.match(r.out, new RegExp(`! ${f.replace(".", "\\.")}`));
    assert.doesNotMatch(r.out, /sheet\.xlsx/, "unsupported files are skipped silently");
  });

  test("a sub-folder named like a note (slides.pdf/) doesn't crash the whole seed", async () => {
    await fs.mkdir(path.join(ctx.sample, "slides.pdf"));
    await put(ctx, { "later.md": "# Later\nPooling shrinks feature maps." });
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.ok((await aiLabs(ctx.app))[0].notes.includes("later.md"), r.out);
  });
});
