// Slice 4 break-it: short answers graded by the model (correct / partial = ½ / wrong), bad grader replies.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { answer, grader, makeQuiz, quizOnDisk, setup, submit, teardown, type Ctx } from "./helpers/quiz.ts";

let ctx: Ctx;
before(async () => (ctx = await setup({ idleMs: 800 })));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

const gradeCalls = () => ctx.model.calls.filter((c) => c.kind === "grade");

/** A quiz of 3 short + 1 mc with the given short answers (undefined = left blank). */
async function shortQuiz(texts: (string | undefined)[]) {
  const { id } = await makeQuiz(ctx, { mc: 1, short: texts.length });
  const disk = await quizOnDisk(ctx, id);
  const shorts = disk.questions.filter((q: any) => q.type === "short");
  for (let i = 0; i < texts.length; i++) if (texts[i] !== undefined) await answer(ctx, id, { questionId: shorts[i].id, text: texts[i] });
  const mc = disk.questions.find((q: any) => q.type === "mc");
  await answer(ctx, id, { questionId: mc.id, choiceIndex: mc.answerIndex });
  ctx.model.calls.length = 0;
  return { id, disk, shorts };
}

describe("grading short answers", () => {
  test("correct = 1, partial = ½, wrong = 0, with feedback; 2.5/4 → 63%", async () => {
    const { id, shorts } = await shortQuiz(["RIGHT idea", "HALF idea", "no clue"]);
    const r = await submit(ctx, id);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data.score, { points: 2.5, total: 4, percent: 63 });
    const byId = new Map(r.data.grades.map((g: any) => [g.questionId, g]));
    assert.deepEqual(shorts.map((q: any) => (byId.get(q.id) as any).verdict), ["correct", "partial", "wrong"]);
    assert.deepEqual(shorts.map((q: any) => (byId.get(q.id) as any).points), [1, 0.5, 0]);
    assert.ok(shorts.every((q: any) => (byId.get(q.id) as any).feedback));
    assert.equal(gradeCalls().length, 1);
    assert.match(gradeCalls()[0].user, /Model answer: model answer/);
  });

  test("blank / whitespace-only short answers are wrong without asking the model", async () => {
    const { id } = await shortQuiz([undefined, "   \n "]);
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    assert.equal(r.data.score.points, 1);
    assert.equal(gradeCalls().length, 0);
  });

  test("grader verdicts in capitals and inside fences/chatter are accepted", async () => {
    const { id } = await shortQuiz(["RIGHT", "RIGHT"]);
    ctx.model.use((c) => "Here:\n```json\n" + grader(c).replace(/"correct"/g, '"CORRECT"') + "\n```");
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    assert.equal(r.data.score.points, 3);
  });

  test("grader misses an id → retried once → still missing → 502, answers kept, quiz still ready", async () => {
    const { id } = await shortQuiz(["RIGHT", "RIGHT"]);
    ctx.model.use(() => JSON.stringify({ grades: [{ id: "q1", verdict: "correct", feedback: "ok" }] }));
    const r = await submit(ctx, id);
    assert.equal(r.status, 502);
    assert.match(r.data.error, /answers are saved/);
    assert.equal(gradeCalls().length, 2);
    assert.ok(gradeCalls()[1].retry);
    const disk = await quizOnDisk(ctx, id);
    assert.equal(disk.status, "ready");
    assert.equal(disk.responses.length, 3);
    ctx.model.reset();
    assert.equal((await submit(ctx, id)).status, 200, "submit again once the model behaves");
  });

  test("bad verdicts / garbage / grades not an array → retry → 502", async () => {
    for (const bad of ['{"grades":[{"id":"q1","verdict":"maybe"},{"id":"q2","verdict":"yes"}]}', "nope", '{"grades":"all good"}', "null", '{"grades":[null]}']) {
      const { id } = await shortQuiz(["RIGHT", "RIGHT"]);
      ctx.model.use(() => bad);
      const r = await submit(ctx, id);
      assert.equal(r.status, 502, `${bad} → ${r.status} ${JSON.stringify(r.data)}`);
      assert.equal(gradeCalls().length, 2, bad);
      ctx.model.reset();
    }
  });

  test("bad first reply, good retry → graded", async () => {
    const { id } = await shortQuiz(["RIGHT", "HALF"]);
    ctx.model.use((c, n) => (n === 1 ? "{oops" : grader(c)));
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    assert.equal(r.data.score.points, 2.5);
  });

  test("grader can't award points to a question it was not asked about (extra ids ignored)", async () => {
    const { id } = await shortQuiz(["RIGHT", undefined]);
    ctx.model.use(() => JSON.stringify({ grades: [{ id: "q1", verdict: "correct" }, { id: "q2", verdict: "correct" }, { id: "q3", verdict: "correct" }] }));
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    assert.equal(r.data.score.points, 2); // mc + one answered short; the blank one stays wrong
  });

  test("model down / HTTP 500 / hang while grading → 502 with a friendly message, answers kept", async () => {
    for (const reply of [{ status: 500, body: "boom" }, { hang: true as const }]) {
      const { id } = await shortQuiz(["RIGHT"]);
      ctx.model.use(() => reply);
      const r = await submit(ctx, id);
      assert.equal(r.status, 502, JSON.stringify(r.data));
      assert.match(r.data.error, /Couldn't reach the model/);
      assert.doesNotMatch(r.data.error, /boom/);
      assert.equal((await quizOnDisk(ctx, id)).status, "ready");
      ctx.model.reset();
    }
  });

  test("grader feedback is capped and non-string feedback is dropped", async () => {
    const { id, shorts } = await shortQuiz(["RIGHT", "RIGHT"]);
    ctx.model.use(() => JSON.stringify({ grades: [{ id: "q1", verdict: "correct", feedback: "f".repeat(5000) }, { id: "q2", verdict: "wrong", feedback: { x: 1 } }] }));
    const r = await submit(ctx, id);
    assert.equal(r.status, 200);
    const g = r.data.grades.filter((x: any) => shorts.some((s: any) => s.id === x.questionId));
    assert.ok(g[0].feedback.length <= 400);
    assert.equal(typeof (g[1].feedback ?? ""), "string");
  });
});
