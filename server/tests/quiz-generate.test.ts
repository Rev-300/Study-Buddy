// Slice 4 break-it: writing a quiz (acceptance, batches, bad model replies, retries, hidden answers).
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { api } from "./helpers/app.ts";
import { goodQuiz, makeQuiz, mcQ, qurl, quizOnDisk, setup, shortQ, tagsIn, teardown, wanted, type Ctx } from "./helpers/quiz.ts";

let ctx: Ctx;
before(async () => (ctx = await setup()));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

const quizCalls = () => ctx.model.calls.filter((c) => c.kind === "quiz");
const HIDDEN = ["answerIndex", "answer", "explanation"];

function assertNoAnswers(q: any) {
  for (const x of q.questions) for (const k of HIDDEN) assert.ok(!x[k], `"${k}" leaked before submit: ${JSON.stringify(x)}`);
  assert.equal(q.grades, undefined);
  assert.equal(q.score, undefined);
}

describe("quiz acceptance", () => {
  test("generate 5 mc → exactly 5 valid questions, every citation exists in the notes", async () => {
    const { created, quiz } = await makeQuiz(ctx, { mc: 5, short: 0 });
    assert.equal(created.status, 202);
    assert.equal(created.data.status, "generating");
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 5);
    const notes = await api(ctx.app, "GET", `/api/courses/${ctx.courseId}/notes`);
    const allTags = new Set(tagsIn(quizCalls()[0].user));
    for (const q of quiz.questions) {
      assert.equal(q.type, "mc");
      assert.equal(q.choices.length, 4);
      assert.equal(q.source.fileName, notes.data[0].fileName);
      assert.ok(allTags.has(`[bio.md §${q.source.location.value}]`), JSON.stringify(q.source));
    }
  });

  test("no answers, explanations, grades or score in the create, get or list response", async () => {
    const { created, id, quiz } = await makeQuiz(ctx, { mc: 3, short: 2 });
    assertNoAnswers(quiz);
    const raw = JSON.stringify(created.data) + JSON.stringify(quiz) + JSON.stringify((await api(ctx.app, "GET", qurl(ctx))).data);
    assert.doesNotMatch(raw, /answerIndex|model answer|Because notes say/);
    const disk = await quizOnDisk(ctx, id);
    assert.equal(disk.questions.filter((q: any) => q.type === "short").length, 2);
  });

  test("20 questions are written in 4 batches of 5 with progress saved between them", async () => {
    const { quiz } = await makeQuiz(ctx, { mc: 12, short: 8 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 20);
    assert.equal(quiz.questions.filter((q: any) => q.type === "mc").length, 12);
    assert.equal(quizCalls().length, 4);
    for (const c of quizCalls()) {
      const w = wanted(c.user);
      assert.equal(w.mc + w.short, 5);
    }
    assert.deepEqual(quiz.progress, { done: 20, total: 20 });
  });

  test("choices are shuffled on the server (model always puts the answer first)", async () => {
    const { id } = await makeQuiz(ctx, { mc: 20, short: 0 });
    const disk = await quizOnDisk(ctx, id);
    const idx = disk.questions.map((q: any) => q.answerIndex);
    assert.ok(new Set(idx).size > 1, `answerIndex never moved: ${idx}`);
    for (const q of disk.questions) assert.match(q.choices[q.answerIndex], /^right /);
  });
});

describe("bad model replies", () => {
  test("fenced JSON with chatter and a <think> block around it is accepted", async () => {
    ctx.model.use((c) => `<think>plan</think>Sure! Here you go:\n\`\`\`json\n${goodQuiz(c)}\n\`\`\`\nGood luck!`);
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 5);
  });

  test("bad JSON → retried once with 'Return only valid JSON' → friendly failure, no crash", async () => {
    ctx.model.use(() => "not json at all {{{");
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "failed");
    assert.match(quiz.error, /couldn't write usable questions/i);
    assert.equal(quizCalls().length, 2);
    assert.ok(quizCalls()[1].retry, "second call must carry the retry instruction");
  });

  test("bad JSON first, good JSON on the retry → ready", async () => {
    ctx.model.use((c, n) => (n === 1 ? "{ oops" : goodQuiz(c)));
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 5);
  });

  test("invalid items are dropped: 3/5 choices, duplicates, bad index, unknown tag, empty text, wrong types", async () => {
    ctx.model.use((c) => {
      const t = tagsIn(c.user)[0];
      return JSON.stringify({
        questions: [
          mcQ(t, { choices: ["a", "b", "c"] }), mcQ(t, { choices: ["a", "b", "c", "d", "e"] }), mcQ(t, { choices: ["a", "A", "b", "c"] }),
          mcQ(t, { answerIndex: 4 }), mcQ(t, { answerIndex: "1" }), mcQ(t, { answerIndex: 1.5 }), mcQ(t, { answerIndex: -1 }),
          mcQ(t, { sourceTag: "[secret.pdf p.99]" }), mcQ(t, { sourceTag: 7 }), mcQ(t, { question: "   " }), mcQ(t, { question: ["x"] }),
          mcQ(t, { choices: ["a", null, "b", "c"] }), mcQ(t, { type: "essay" }), 42, "str", [],
          mcQ(t), mcQ(t, { sourceTag: t.slice(1, -1) }), // a valid one, and one whose tag lost its brackets (tolerated)
        ],
      });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "ready");
    assert.equal(quiz.questions.length, 2);
    assert.match(quiz.note, /Only 2 of 5/);
  });

  test("a null item in the list does not throw away the valid questions next to it", async () => {
    ctx.model.use((c) => {
      const t = tagsIn(c.user)[0];
      return JSON.stringify({ questions: [null, mcQ(t), mcQ(t), mcQ(t), mcQ(t), mcQ(t)] });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "ready", `got ${quiz.status}: ${quiz.error}`);
    assert.equal(quiz.questions.length, 5);
  });

  test("questions: not an array / top-level array / empty object → failed, never a crash", async () => {
    for (const reply of ['{"questions":"lots"}', "[1,2,3]", "{}", '{"questions":[]}']) {
      ctx.model.reset();
      ctx.model.use(() => reply);
      const { quiz } = await makeQuiz(ctx, { mc: 2 });
      assert.equal(quiz.status, "failed", reply);
    }
  });

  test("more questions than asked → trimmed to exactly what was asked", async () => {
    ctx.model.use((c) => JSON.stringify({ questions: Array.from({ length: 9 }, () => mcQ(tagsIn(c.user)[0])) }));
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.questions.length, 5);
  });

  test("mc only: short questions in the reply are never used", async () => {
    ctx.model.use((c) => {
      const t = tagsIn(c.user)[0];
      return JSON.stringify({ questions: [shortQ(t), shortQ(t), mcQ(t), mcQ(t), mcQ(t), mcQ(t), mcQ(t)] });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.questions.length, 5);
    assert.ok(quiz.questions.every((q: any) => q.type === "mc"));
  });

  test("model writes the wrong type first (5 short for 5 mc) → the retry must still be tried", async () => {
    ctx.model.use((c, n) => {
      const t = tagsIn(c.user)[0];
      if (n === 1) return JSON.stringify({ questions: Array.from({ length: 5 }, () => shortQ(t)) });
      return goodQuiz(c);
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    assert.equal(quiz.status, "ready", `got ${quiz.status}: ${quiz.error}`);
    assert.equal(quiz.questions.length, 5);
  });

  test("the same question repeated within one batch is not kept twice", async () => {
    ctx.model.use((c) => {
      const q = mcQ(tagsIn(c.user)[0]);
      return JSON.stringify({ questions: [q, q, q, q, q] });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 5 });
    const texts = quiz.questions.map((q: any) => q.question.toLowerCase());
    assert.equal(new Set(texts).size, texts.length, `duplicates kept: ${texts.join(" | ")}`);
  });

  test("the same questions in every batch → duplicates across batches are dropped", async () => {
    ctx.model.use((c) => {
      const t = tagsIn(c.user)[0];
      return JSON.stringify({ questions: [1, 2, 3, 4, 5].map((i) => ({ ...mcQ(t), question: `Repeated ${i}?` })) });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 10 });
    assert.equal(quiz.questions.length, 5);
    assert.match(quiz.note, /Only 5 of 10/);
  });

  test("source tag from another batch's excerpts is rejected", async () => {
    let first: string[] = [];
    ctx.model.use((c, n) => {
      const tags = tagsIn(c.user);
      if (n === 1) first = tags;
      const foreign = first.find((t) => !tags.includes(t));
      return JSON.stringify({ questions: Array.from({ length: 5 }, () => mcQ(n === 1 ? tags[0] : foreign ?? "[nope]")) });
    });
    const { quiz } = await makeQuiz(ctx, { mc: 10 });
    assert.equal(quiz.questions.length, 5);
  });
});
