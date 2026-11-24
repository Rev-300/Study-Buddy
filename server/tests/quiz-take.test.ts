// Slice 4 break-it: answering, submitting, retaking (mc-only quizzes; grading has its own file).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { api } from "./helpers/app.ts";
import { answer, makeQuiz, qurl, quizOnDisk, setup, submit, teardown, waitQuiz, type Ctx } from "./helpers/quiz.ts";

let ctx: Ctx;
before(async () => (ctx = await setup()));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("saving answers", () => {
  test("bad answers are rejected with 400/404/409 and nothing is saved", async () => {
    const { id, quiz } = await makeQuiz(ctx, { mc: 2, short: 1 });
    const mc = quiz.questions.find((q: any) => q.type === "mc");
    const sh = quiz.questions.find((q: any) => q.type === "short");
    const cases: [unknown, number][] = [
      [{}, 400], [{ questionId: "nope", choiceIndex: 0 }, 400], [{ questionId: crypto.randomUUID(), choiceIndex: 0 }, 404],
      [{ questionId: mc.id, choiceIndex: 4 }, 400], [{ questionId: mc.id, choiceIndex: -1 }, 400], [{ questionId: mc.id, choiceIndex: 1.5 }, 400],
      [{ questionId: mc.id, choiceIndex: "1" }, 400], [{ questionId: mc.id }, 400], [{ questionId: mc.id, text: "B" }, 400],
      [{ questionId: sh.id }, 400], [{ questionId: sh.id, text: 5 }, 400], [{ questionId: sh.id, choiceIndex: 1 }, 400],
      [{ questionId: sh.id, text: "x".repeat(2001) }, 400],
    ];
    for (const [body, status] of cases) assert.equal((await answer(ctx, id, body)).status, status, JSON.stringify(body).slice(0, 80));
    assert.deepEqual((await quizOnDisk(ctx, id)).responses, []);
  });

  test("valid answers save, overwrite, clear (null / empty text) and survive a reload", async () => {
    const { id, quiz } = await makeQuiz(ctx, { mc: 2, short: 1 });
    const [a, b] = quiz.questions.filter((q: any) => q.type === "mc");
    const sh = quiz.questions.find((q: any) => q.type === "short");
    assert.equal((await answer(ctx, id, { questionId: a.id, choiceIndex: 1 })).status, 200);
    assert.equal((await answer(ctx, id, { questionId: a.id, choiceIndex: 3 })).status, 200);
    assert.equal((await answer(ctx, id, { questionId: b.id, choiceIndex: 2 })).status, 200);
    assert.equal((await answer(ctx, id, { questionId: b.id, choiceIndex: null })).status, 200);
    assert.equal((await answer(ctx, id, { questionId: sh.id, text: "x".repeat(2000) })).status, 200);
    assert.equal((await answer(ctx, id, { questionId: sh.id, text: "héllo 😀 <b>" })).status, 200);
    const r = (await api(ctx.app, "GET", qurl(ctx, id))).data.responses;
    assert.equal(r.length, 3);
    assert.equal(r.find((x: any) => x.questionId === a.id).choiceIndex, 3);
    assert.equal(r.find((x: any) => x.questionId === b.id).choiceIndex, undefined);
    assert.equal(r.find((x: any) => x.questionId === sh.id).text, "héllo 😀 <b>");
  });

  test("20 answers at once → all 20 saved, none lost", async () => {
    const { id, quiz } = await makeQuiz(ctx, { mc: 20 });
    const rs = await Promise.all(quiz.questions.map((q: any, i: number) => answer(ctx, id, { questionId: q.id, choiceIndex: i % 4 })));
    assert.ok(rs.every((r) => r.status === 200));
    assert.equal((await quizOnDisk(ctx, id)).responses.length, 20);
  });

  test("answering while still generating → 409", async () => {
    ctx.model.state.delayMs = 400;
    const c = await api(ctx.app, "POST", qurl(ctx), { mc: 1 });
    const r = await answer(ctx, c.data.id, { questionId: crypto.randomUUID(), choiceIndex: 0 });
    assert.equal(r.status, 409);
    assert.equal((await submit(ctx, c.data.id)).status, 409);
    await waitQuiz(ctx, c.data.id);
  });
});

describe("submit, results, retake", () => {
  test("score matches the right answers; answers + explanations shown only after submit", async () => {
    const { id } = await makeQuiz(ctx, { mc: 4 });
    const disk = await quizOnDisk(ctx, id);
    const [q0, q1, q2] = disk.questions;
    await answer(ctx, id, { questionId: q0.id, choiceIndex: q0.answerIndex });
    await answer(ctx, id, { questionId: q1.id, choiceIndex: q1.answerIndex });
    await answer(ctx, id, { questionId: q2.id, choiceIndex: (q2.answerIndex + 1) % 4 }); // q3 left blank
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.score, { points: 2, total: 4, percent: 50 });
    assert.equal(r.data.status, "submitted");
    assert.equal(r.data.grades.length, 4);
    assert.match(r.data.grades[3].feedback, /No answer/);
    assert.equal(typeof r.data.questions[0].answerIndex, "number");
    assert.ok(r.data.questions[0].explanation);
    assert.equal(ctx.model.calls.filter((c) => c.kind === "grade").length, 0, "an all-mc quiz must not call the model");
    const list = (await api(ctx.app, "GET", qurl(ctx))).data.find((x: any) => x.id === id);
    assert.deepEqual(list.score, { points: 2, total: 4, percent: 50 });
  });

  test("submit twice at once → exactly one 200 and one 409; after submit, answers are locked", async () => {
    const { id, quiz } = await makeQuiz(ctx, { mc: 2 });
    const rs = await Promise.all([submit(ctx, id), submit(ctx, id), submit(ctx, id)]);
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409, 409]);
    assert.equal((await answer(ctx, id, { questionId: quiz.questions[0].id, choiceIndex: 0 })).status, 409);
  });

  test("retake clears answers and grades, hides answers again, keeps questions; retake twice → 409", async () => {
    const { id } = await makeQuiz(ctx, { mc: 2 });
    const disk = await quizOnDisk(ctx, id);
    await answer(ctx, id, { questionId: disk.questions[0].id, choiceIndex: disk.questions[0].answerIndex });
    assert.equal((await api(ctx.app, "POST", `${qurl(ctx, id)}/retake`)).status, 409, "retake before submit");
    await submit(ctx, id);
    const r = await api(ctx.app, "POST", `${qurl(ctx, id)}/retake`);
    assert.equal(r.status, 200);
    assert.equal(r.data.status, "ready");
    assert.deepEqual(r.data.responses, []);
    assert.equal(r.data.score, undefined);
    assert.equal(r.data.questions[0].answerIndex, undefined);
    assert.deepEqual(r.data.questions.map((q: any) => q.id), disk.questions.map((q: any) => q.id));
    assert.equal((await api(ctx.app, "POST", `${qurl(ctx, id)}/retake`)).status, 409);
    await answer(ctx, id, { questionId: disk.questions[1].id, choiceIndex: disk.questions[1].answerIndex });
    const s = await submit(ctx, id);
    assert.deepEqual(s.data.score, { points: 1, total: 2, percent: 50 });
  });

  test("percent is rounded (1 of 3 → 33)", async () => {
    const { id } = await makeQuiz(ctx, { mc: 3 });
    const q = (await quizOnDisk(ctx, id)).questions[0];
    await answer(ctx, id, { questionId: q.id, choiceIndex: q.answerIndex });
    assert.deepEqual((await submit(ctx, id)).data.score, { points: 1, total: 3, percent: 33 });
  });

  test("answer saved while a submit is grading → that submit fails with 409, nothing lost", async () => {
    const { id, quiz } = await makeQuiz(ctx, { mc: 1, short: 1 });
    const sh = quiz.questions.find((q: any) => q.type === "short");
    await answer(ctx, id, { questionId: sh.id, text: "RIGHT first" });
    ctx.model.state.delayMs = 300;
    const pending = submit(ctx, id);
    await sleep(100);
    await answer(ctx, id, { questionId: sh.id, text: "RIGHT changed" });
    const r = await pending;
    assert.equal(r.status, 409);
    const disk = await quizOnDisk(ctx, id);
    assert.equal(disk.status, "ready");
    assert.equal(disk.responses.find((x: any) => x.questionId === sh.id).text, "RIGHT changed");
  });
});
