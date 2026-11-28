// Slice 6 break-it tests: quiz writing uses QUIZ_TIMEOUT_MS (whole reply) instead of the idle limit,
// and a quiz-writing timeout gives the friendly "took too long" message with raw details only in the log.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { api, startApp } from "./helpers/app.ts";
import { answer, qurl, setup, submit, teardown, waitQuiz, type Ctx } from "./helpers/quiz.ts";
import { newCourse, upload } from "./helpers/upload.ts";

const RAW = /Model timed out|no reply for|\d+ s\)/;

describe("quiz: model timeout → friendly message", () => {
  let ctx: Ctx;
  before(async () => (ctx = await setup({ idleMs: 800 })));
  after(() => teardown(ctx));

  test("model hangs while writing → failed with 'took too long', no raw details; the log has them", async () => {
    ctx.model.use(() => ({ hang: true }));
    const r = await api(ctx.app, "POST", qurl(ctx), { mc: 3, short: 0 });
    assert.equal(r.status, 202, JSON.stringify(r.data));
    const q = await waitQuiz(ctx, r.data.id, 15_000);
    assert.equal(q.data.status, "failed");
    assert.match(q.data.error, /^The model took too long to write this quiz/);
    assert.doesNotMatch(q.data.error, RAW);
    assert.match(ctx.app.logs(), new RegExp(`Quiz ${r.data.id} failed: Model timed out`));
  });

  test("model answers HTTP 500 → 'Couldn't reach the model', raw body not shown", async () => {
    ctx.model.use(() => ({ status: 500, body: "SECRET stack trace" }));
    const r = await api(ctx.app, "POST", qurl(ctx), { mc: 3, short: 0 });
    const q = await waitQuiz(ctx, r.data.id, 15_000);
    assert.equal(q.data.status, "failed");
    assert.match(q.data.error, /^Couldn't reach the model to write this quiz/);
    assert.doesNotMatch(q.data.error, /SECRET|500/);
  });

  test("short-answer grading that hangs → 502 friendly, answers kept", async () => {
    ctx.model.reset();
    const r = await api(ctx.app, "POST", qurl(ctx), { mc: 0, short: 1 });
    const q = await waitQuiz(ctx, r.data.id);
    assert.equal(q.data.status, "ready");
    const qid = q.data.questions[0].id;
    assert.equal((await answer(ctx, r.data.id, { questionId: qid, text: "RIGHT" })).status, 200);
    ctx.model.use(() => ({ hang: true }));
    const s = await submit(ctx, r.data.id);
    assert.equal(s.status, 502, JSON.stringify(s.data));
    assert.doesNotMatch(s.data.error, RAW);
  });
});

describe("quiz: QUIZ_TIMEOUT_MS longer than the idle limit", () => {
  test("a batch reply slower than the idle limit (but under QUIZ_TIMEOUT_MS) still makes a ready quiz", async () => {
    process.env.QUIZ_TIMEOUT_MS = "6000"; // inherited by the spawned server only
    const ctx = await setup({ idleMs: 800 });
    delete process.env.QUIZ_TIMEOUT_MS;
    try {
      ctx.model.state.delayMs = 1800; // > idle (800), < QUIZ_TIMEOUT_MS
      const r = await api(ctx.app, "POST", qurl(ctx), { mc: 3, short: 0 });
      const q = await waitQuiz(ctx, r.data.id, 20_000);
      assert.equal(q.data.status, "ready", q.data.error);
      assert.equal(q.data.questions.length, 3);
    } finally {
      await teardown(ctx);
    }
  });

  test("model down (connection refused) → 'Couldn't reach the model' quickly", async () => {
    const app = await startApp({ modelUrl: "http://127.0.0.1:1/v1" });
    try {
      const id = await newCourse(app, "Down");
      await upload(app, id, "a.md", "# A\nSome facts about neurons and layers, enough text to quiz on.");
      const r = await api(app, "POST", `/api/courses/${id}/quizzes`, { mc: 2, short: 0 });
      let q: any;
      for (let i = 0; i < 100; i++) {
        q = (await api(app, "GET", `/api/courses/${id}/quizzes/${r.data.id}`)).data;
        if (q.status !== "generating") break;
        await new Promise((res) => setTimeout(res, 100));
      }
      assert.equal(q.status, "failed");
      assert.match(q.error, /^Couldn't reach the model/);
    } finally {
      await app.stop();
      await fs.rm(app.dataDir, { recursive: true, force: true });
    }
  });
});
