// Slice 4 break-it: model down / hanging / erroring while writing, concurrent quizzes,
// things deleted mid-generation, and a restart in the middle of writing.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { api, startApp } from "./helpers/app.ts";
import { goodQuiz, makeQuiz, qurl, setup, teardown, waitQuiz, type Ctx } from "./helpers/quiz.ts";
import { stillAlive } from "./helpers/upload.ts";

let ctx: Ctx;
before(async () => (ctx = await setup({ idleMs: 800 })));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const quizCalls = () => ctx.model.calls.filter((c) => c.kind === "quiz");

describe("model failures while writing", () => {
  test("HTTP 500 → failed with a friendly 'check Bionic' message, no retry", async () => {
    ctx.model.use(() => ({ status: 500, body: "boom" }));
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "failed");
    assert.match(quiz.error, /Bionic/);
    assert.doesNotMatch(quiz.error, /boom|500/);
    assert.equal(quizCalls().length, 1);
    assert.ok(await stillAlive(ctx.app));
  });

  test("model hangs → idle timeout → failed (not stuck on 'generating')", async () => {
    ctx.model.use(() => ({ hang: true }));
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "failed");
    assert.match(quiz.error, /model/i);
  });

  test("non-JSON HTTP body from the model → failed, server alive", async () => {
    ctx.model.use(() => ({ raw: "<html>proxy error</html>" }));
    const { quiz } = await makeQuiz(ctx, { mc: 3 });
    assert.equal(quiz.status, "failed");
    assert.ok(await stillAlive(ctx.app));
  });

  test("empty content / only a <think> block → retried, then failed", async () => {
    ctx.model.use((_c, n) => (n === 1 ? "" : "<think>hmm</think>"));
    const { quiz } = await makeQuiz(ctx, { mc: 3 });
    assert.equal(quiz.status, "failed");
    assert.equal(quizCalls().length, 2);
  });

  // Changed with the reviewer's agreement (review round 2): batches written before a model failure are kept.
  test("model dies on batch 2 → batch 1 kept (ready + note), answers still hidden before submit", async () => {
    ctx.model.use((c, n) => (n === 1 ? goodQuiz(c) : { status: 503 }));
    const { quiz } = await makeQuiz(ctx, { mc: 10 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 5);
    assert.match(quiz.note, /Only 5 of 10 .*model stopped responding/);
    for (const q of quiz.questions) for (const k of ["answerIndex", "answer", "explanation"]) assert.ok(!q[k], `${k} leaked`);
    assert.equal((await api(ctx.app, "PUT", `${qurl(ctx, quiz.id)}/responses`, { questionId: quiz.questions[0].id, choiceIndex: 0 })).status, 200);
    const s = await api(ctx.app, "POST", `${qurl(ctx, quiz.id)}/submit`);
    assert.equal(s.status, 200);
    assert.equal(s.data.score.total, 5);
  });

  test("model hangs on batch 3 of 4 → batches 1–2 kept; a later quiz still runs", async () => {
    ctx.model.use((c, n) => (n <= 2 ? goodQuiz(c) : { hang: true }));
    const { quiz } = await makeQuiz(ctx, { mc: 20 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 10);
    assert.equal(quizCalls().length, 3, "no batch 4 after the model stopped");
    ctx.model.reset();
    assert.equal((await makeQuiz(ctx, { mc: 2 })).quiz.status, "ready");
  });

  test("batch 1 all invalid, then the model dies on batch 2 → failed (nothing to keep)", async () => {
    ctx.model.use((_c, n) => (n <= 2 ? "nope" : { status: 500 }));
    const { quiz } = await makeQuiz(ctx, { mc: 10 });
    assert.equal(quiz.status, "failed");
    assert.match(quiz.error, /Bionic/);
  });
});

describe("concurrency and deletes during writing", () => {
  test("two quizzes at once: unique default names, never two model calls at the same time", async () => {
    let inflight = 0;
    let peak = 0;
    ctx.model.use(async (c) => {
      peak = Math.max(peak, ++inflight);
      await sleep(150);
      inflight--;
      return goodQuiz(c);
    });
    const [a, b] = await Promise.all([api(ctx.app, "POST", qurl(ctx), { mc: 5 }), api(ctx.app, "POST", qurl(ctx), { mc: 5 })]);
    assert.equal(a.status, 202);
    assert.equal(b.status, 202);
    assert.notEqual(a.data.name, b.data.name);
    const [ra, rb] = await Promise.all([waitQuiz(ctx, a.data.id), waitQuiz(ctx, b.data.id)]);
    assert.equal(ra.data.status, "ready");
    assert.equal(rb.data.status, "ready");
    assert.equal(peak, 1);
  });

  test("a queued quiz shows 'generating' (not 'interrupted') while it waits for the model", async () => {
    ctx.model.use(async (c) => (await sleep(400), goodQuiz(c)));
    const a = await api(ctx.app, "POST", qurl(ctx), { mc: 5 });
    const b = await api(ctx.app, "POST", qurl(ctx), { mc: 5 });
    await sleep(100);
    const rb = await api(ctx.app, "GET", qurl(ctx, b.data.id));
    assert.equal(rb.data.status, "generating");
    await waitQuiz(ctx, a.data.id);
    await waitQuiz(ctx, b.data.id);
  });

  test("quiz deleted while writing → stays deleted, nothing written back, next quiz still runs", async () => {
    ctx.model.use(async (c) => (await sleep(300), goodQuiz(c)));
    const a = await api(ctx.app, "POST", qurl(ctx), { mc: 15 });
    await sleep(100);
    assert.equal((await api(ctx.app, "DELETE", qurl(ctx, a.data.id))).status, 200);
    await sleep(800);
    assert.equal((await api(ctx.app, "GET", qurl(ctx, a.data.id))).status, 404);
    assert.ok(quizCalls().length <= 2, `kept calling the model for a deleted quiz: ${quizCalls().length} calls`);
    ctx.model.reset();
    const { quiz } = await makeQuiz(ctx, { mc: 2 });
    assert.equal(quiz.status, "ready");
  });

  test("course deleted while writing → course folder is not recreated", async () => {
    const courseId = (await api(ctx.app, "POST", "/api/courses", { name: "Doomed" })).data.id;
    const { upload } = await import("./helpers/upload.ts");
    await upload(ctx.app, courseId, "n.md", "# A\nSome fact about A.\n# B\nAnother fact about B.");
    ctx.model.use(async (c) => (await sleep(300), goodQuiz(c)));
    const a = await api(ctx.app, "POST", qurl(ctx, "", courseId), { mc: 5 });
    await sleep(100);
    assert.equal((await api(ctx.app, "DELETE", `/api/courses/${courseId}`)).status, 200);
    await sleep(600);
    const fs = await import("node:fs/promises");
    await assert.rejects(fs.stat(`${ctx.app.dataDir}/courses/${courseId}`));
    assert.equal((await api(ctx.app, "GET", qurl(ctx, a.data.id, courseId))).status, 404);
  });

  test("selected note deleted before writing starts → failed with a clear message", async () => {
    const { upload } = await import("./helpers/upload.ts");
    const extra = (await upload(ctx.app, ctx.courseId, "extra.md", "# X\nFact X.")).data.id;
    ctx.model.use(async (c) => (await sleep(400), goodQuiz(c)));
    const blocker = await api(ctx.app, "POST", qurl(ctx), { mc: 5 }); // holds the model lock
    const q = await api(ctx.app, "POST", qurl(ctx), { mc: 2, noteIds: [extra] });
    assert.equal(q.status, 202);
    assert.equal((await api(ctx.app, "DELETE", `/api/courses/${ctx.courseId}/notes/${extra}`)).status, 200);
    const r = await waitQuiz(ctx, q.data.id);
    assert.equal(r.data.status, "failed");
    assert.match(r.data.error, /no longer in this course/);
    await waitQuiz(ctx, blocker.data.id);
  });
});

describe("restart in the middle of writing", () => {
  test("a quiz cut off by a restart shows a clear failed state and can be deleted", async () => {
    ctx.model.use(() => ({ hang: true }));
    const a = await api(ctx.app, "POST", qurl(ctx), { mc: 5 });
    await sleep(150);
    await ctx.app.stop();
    ctx.model.reset();
    ctx.app = await startApp({ modelUrl: ctx.model.url, dataDir: ctx.app.dataDir, idleMs: 800 });
    const r = await api(ctx.app, "GET", qurl(ctx, a.data.id));
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "failed");
    assert.match(r.data.error, /interrupted/);
    const list = await api(ctx.app, "GET", qurl(ctx));
    assert.equal(list.data.find((x: any) => x.id === a.data.id).status, "failed");
    assert.equal((await api(ctx.app, "PATCH", qurl(ctx, a.data.id), { name: "Renamed" })).data.status, "failed");
    assert.equal((await api(ctx.app, "DELETE", qurl(ctx, a.data.id))).status, 200);
  });

  test("a ready quiz is still viewable after a restart; model down → new quiz fails clearly", async () => {
    const { id } = await makeQuiz(ctx, { mc: 2 });
    await ctx.app.stop();
    ctx.app = await startApp({ modelUrl: "http://127.0.0.1:9/v1", dataDir: ctx.app.dataDir, idleMs: 800 });
    const r = await api(ctx.app, "GET", qurl(ctx, id));
    assert.equal(r.data.status, "ready");
    assert.equal(r.data.questions.length, 2);
    const { quiz } = await makeQuiz(ctx, { mc: 2 });
    assert.equal(quiz.status, "failed");
    assert.match(quiz.error, /Bionic/);
  });
});
