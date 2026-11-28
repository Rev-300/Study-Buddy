// Slice 6 break-it tests: the seed's example chat and quiz when the model is down, says
// "not covered", errors or writes a bad quiz, plus re-runs that must recover without piling up.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { api } from "./helpers/app.ts";
import { aiLabs, answered, put, runSeed, setupSeed, teardownSeed, type SeedCtx } from "./helpers/seed.ts";

const MD = `# Intro\nBackpropagation sends the error backwards through the network.\n\n# Layers\nA neural network has layers of neurons.`;
const GOOD = "Backprop sends errors backwards [a.md §Intro].";

let ctx: SeedCtx;
const lab = async () => (await aiLabs(ctx.app))[0];
const del = (url: string) => api(ctx.app, "DELETE", url);

/** Fresh state for each test: no AI Lab course, sample = a.md, model healthy. */
async function reset() {
  for (const c of (await api(ctx.app, "GET", "/api/courses")).data) await del(`/api/courses/${c.id}`);
  Object.assign(ctx.model.state, { models: 200, answer: GOOD, quiz: "good" });
}

before(async () => {
  ctx = await setupSeed();
  await put(ctx, { "a.md": MD });
});
after(() => teardownSeed(ctx));
beforeEach(reset);

describe("seed: model down", () => {
  test("model unreachable → notes seeded, examples skipped with a clear message, exit 0; re-run with model up adds them", async () => {
    const r = await runSeed(ctx, { modelUrl: "http://127.0.0.1:1/v1" });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /isn't reachable: skipped the example chat and quiz/);
    let l = await lab();
    assert.deepEqual(l.notes, ["a.md"]);
    assert.equal(l.chats.length + l.quizzes.length, 0);
    const r2 = await runSeed(ctx);
    assert.equal(r2.code, 0, r2.out);
    l = await lab();
    assert.equal(l.chats.length, 1);
    assert.ok(answered(l.chats[0]));
    assert.equal(l.quizzes.length, 1);
  });

  test("/models answers 503 → treated as down", async () => {
    ctx.model.state.models = 503;
    const calls = ctx.model.state.chatCalls + ctx.model.state.quizCalls;
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /skipped the example chat and quiz/);
    assert.equal(ctx.model.state.chatCalls + ctx.model.state.quizCalls, calls);
  });
});

describe("seed: example chat", () => {
  test("the question from the command line is the one asked", async () => {
    const r = await runSeed(ctx, { args: ["What", "is", "backpropagation?"] });
    assert.equal(r.code, 0, r.out);
    const user = (await lab()).chats[0].messages.find((m: any) => m.role === "user");
    assert.equal(user.content, "What is backpropagation?");
  });

  test("an existing answered chat → no new chat and the model isn't asked", async () => {
    await runSeed(ctx);
    const calls = ctx.model.state.chatCalls;
    await runSeed(ctx);
    assert.equal((await lab()).chats.length, 1);
    assert.equal(ctx.model.state.chatCalls, calls);
  });

  test("model errors on the answer → 'no answer', exit 0; re-run recovers", async () => {
    ctx.model.state.answer = { status: 500 };
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /no answer/);
    ctx.model.state.answer = GOOD;
    await runSeed(ctx);
    assert.ok((await lab()).chats.some(answered));
  });

  test("'not covered' → hint printed; re-runs don't pile up unanswered example chats", async () => {
    ctx.model.state.answer = "Your notes for this course don't cover that. Try uploading notes on it.";
    const r = await runSeed(ctx);
    assert.match(r.out, /notes didn't cover it/);
    await runSeed(ctx);
    await runSeed(ctx);
    const n = (await lab()).chats.length;
    assert.ok(n <= 1, `three seed runs left ${n} "not covered" example chats in the demo course`);
  });

  test("curly-apostrophe 'not covered' counts as not covered on the re-run too (a real answer is then made)", async () => {
    ctx.model.state.answer = "Your notes for this course don’t cover that. Upload notes on it.";
    const r = await runSeed(ctx);
    assert.match(r.out, /notes didn't cover it/);
    ctx.model.state.answer = GOOD;
    await runSeed(ctx);
    const chats = (await lab()).chats;
    assert.ok(
      chats.some((c: any) => c.messages.some((m: any) => m.role === "assistant" && m.content === GOOD)),
      `re-run skipped the chat: it took the curly "not covered" reply as an answer:\n${JSON.stringify(chats.map((c: any) => c.messages.map((m: any) => m.content)))}`,
    );
  });

  test("a partly covered answer (\"…the notes don't cover that part\") is reported as answered, like the server sees it", async () => {
    ctx.model.state.answer = `${GOOD} The notes don't cover that part in more detail.`;
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /example chat: .*answered\s*$/m);
    assert.doesNotMatch(r.out, /notes didn't cover it/, r.out);
  });
});

describe("seed: example quiz", () => {
  test("quiz writing fails → 'failed: <friendly>' and exit 0; re-run makes a ready quiz", async () => {
    ctx.model.state.quiz = "this is not json";
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /example quiz: .*failed: /);
    ctx.model.state.quiz = "good";
    const r2 = await runSeed(ctx);
    assert.equal(r2.code, 0, r2.out);
    const qs = (await lab()).quizzes;
    assert.equal(qs.filter((q) => q.status === "ready").length, 1, JSON.stringify(qs));
  });

  test("model gives HTTP 500 for quizzes → friendly error, no raw model text in the output", async () => {
    ctx.model.state.quiz = { status: 500 };
    const r = await runSeed(ctx);
    assert.match(r.out, /failed: Couldn't reach the model/);
    assert.doesNotMatch(r.out, /fake model error/);
  });

  test("an existing ready quiz → no new quiz and the model isn't asked", async () => {
    await runSeed(ctx);
    const calls = ctx.model.state.quizCalls;
    const r = await runSeed(ctx);
    assert.match(r.out, /= example quiz/);
    assert.equal(ctx.model.state.quizCalls, calls);
    assert.equal((await lab()).quizzes.length, 1);
  });
});
