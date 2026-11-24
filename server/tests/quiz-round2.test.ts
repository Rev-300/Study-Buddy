// Slice 4 break-it, round 2: the review fixes (brace-matching JSON extraction, numeric fields,
// typed retry, in-batch duplicates, damaged-file shapes).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { api } from "./helpers/app.ts";
import { goodQuiz, makeQuiz, mcQ, qurl, setup, tagsIn, teardown, type Ctx } from "./helpers/quiz.ts";

let ctx: Ctx;
before(async () => (ctx = await setup()));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

describe("numbers in fields", () => {
  test("choices [2,4,6,8] are accepted as text; [2,'2',4,6] is a duplicate; NaN-like / booleans rejected", async () => {
    ctx.model.use((c) => {
      const t = tagsIn(c.user)[0];
      return JSON.stringify({
        questions: [
          mcQ(t, { choices: [2, 4, 6, 8], answerIndex: 1 }), mcQ(t, { choices: [2, "2", 4, 6] }),
          mcQ(t, { choices: [true, false, "x", "y"] }), mcQ(t, { choices: [1e400, 1, 2, 3] }), mcQ(t, { choices: [0, -0, 1, 2] }),
        ],
      }).replace("1e400", "1e400");
    });
    const { quiz, id } = await makeQuiz(ctx, { mc: 2 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 1, JSON.stringify(quiz.questions.map((q: any) => q.choices)));
    assert.deepEqual([...quiz.questions[0].choices].sort(), ["2", "4", "6", "8"]);
    const s = await api(ctx.app, "POST", `${qurl(ctx, id)}/submit`);
    assert.equal(s.data.questions[0].choices[s.data.questions[0].answerIndex], "4");
  });
});

describe("retry is judged on usable questions", () => {
  test("5 copies of one question first → retry is still tried and gives 5 different questions", async () => {
    ctx.model.use((c, n) => {
      if (n > 1) return goodQuiz(c);
      const q = mcQ(tagsIn(c.user)[0]);
      return JSON.stringify({ questions: [q, q, q, q, q] });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(ctx.model.calls.filter((c) => c.kind === "quiz").length, 2, "duplicates must not count as usable");
    assert.equal(quiz.questions.length, 5);
  });

  test("mixed quiz: the batch asks for both types and keeps the asked-for counts", async () => {
    const { quiz } = await makeQuiz(ctx, { mc: 3, short: 2 });
    assert.equal(quiz.questions.filter((q: any) => q.type === "mc").length, 3);
    assert.equal(quiz.questions.filter((q: any) => q.type === "short").length, 2);
  });
});

describe("damaged quiz files", () => {
  const file = (id: string) => `${ctx.app.dataDir}/courses/${ctx.courseId}/quizzes/${id}.json`;
  const shapes: [string, string][] = [
    ["{}", "{}"], ["array", "[]"], ["string", '"hello"'], ["number", "42"], ["null", "null"],
    ["no settings", JSON.stringify({ name: "x", createdAt: "2026-01-01", status: "ready", progress: {}, questions: [], responses: [] })],
    ["name not a string", JSON.stringify({ name: 5, createdAt: "2026-01-01", status: "ready", settings: {}, progress: {}, questions: [], responses: [] })],
  ];
  for (const [label, content] of shapes) {
    test(`file is ${label} → list still works, GET doesn't crash, DELETE removes it`, async () => {
      const id = crypto.randomUUID();
      await fs.writeFile(file(id), content);
      const list = await api(ctx.app, "GET", qurl(ctx));
      assert.equal(list.status, 200);
      assert.ok(!list.data.some((q: any) => q.id === id));
      const g = await api(ctx.app, "GET", qurl(ctx, id));
      assert.ok([404, 500].includes(g.status) && typeof g.data.error === "string", `${g.status} ${JSON.stringify(g.data)}`);
      assert.equal((await api(ctx.app, "POST", qurl(ctx), { mc: 1 })).status, 202);
      const d = await api(ctx.app, "DELETE", qurl(ctx, id));
      assert.equal(d.status, 200, `damaged file could not be deleted: ${d.status} ${JSON.stringify(d.data)}`);
      await assert.rejects(fs.stat(file(id)));
    });
  }
});
