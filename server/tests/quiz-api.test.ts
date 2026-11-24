// Slice 4 break-it: creating quizzes with bad input, bad ids, names, rename and delete.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { api } from "./helpers/app.ts";
import { makeQuiz, qurl, setup, teardown, waitQuiz, type Ctx } from "./helpers/quiz.ts";
import { isJsonError, newCourse, stillAlive } from "./helpers/upload.ts";

let ctx: Ctx;
before(async () => (ctx = await setup()));
after(() => teardown(ctx));
beforeEach(() => ctx.model.reset());

const post = (body: unknown, courseId = ctx.courseId) => api(ctx.app, "POST", qurl(ctx, "", courseId), body);
const quizCalls = () => ctx.model.calls.filter((c) => c.kind === "quiz");

describe("create: counts and notes", () => {
  const bad: [string, unknown][] = [
    ["0/0", { mc: 0, short: 0 }], ["nothing", {}], ["21 mc", { mc: 21 }], ["15+6", { mc: 15, short: 6 }], ["negative", { mc: -1, short: 3 }],
    ["float", { mc: 2.5 }], ["string", { mc: "5" }], ["null", { mc: null }], ["bool", { mc: true }], ["NaN-ish", { mc: 1e309 }],
    ["huge", { mc: 1e9 }], ["array", { mc: [5] }], ["noteIds string", { mc: 1, noteIds: "all" }], ["noteIds numbers", { mc: 1, noteIds: [1] }],
    ["noteIds empty", { mc: 1, noteIds: [] }], ["noteIds foreign", { mc: 1, noteIds: [crypto.randomUUID()] }], ["noteIds traversal", { mc: 1, noteIds: ["../../x"] }],
  ];
  for (const [name, body] of bad) {
    test(`rejects ${name} with a 400 JSON error and writes nothing`, async () => {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(r.data));
      assert.ok(isJsonError(r));
    });
  }

  test("no quiz file and no model call came from any rejected request", async () => {
    const list = await api(ctx.app, "GET", qurl(ctx));
    assert.deepEqual(list.data, []);
    assert.equal(quizCalls().length, 0);
  });

  test("body that is not JSON / an array / missing → 400, server alive", async () => {
    assert.equal((await api(ctx.app, "POST", qurl(ctx), undefined, "{bad")).status, 400);
    assert.equal((await api(ctx.app, "POST", qurl(ctx), [1, 2])).status, 400);
    assert.equal((await api(ctx.app, "POST", qurl(ctx))).status, 400);
    assert.ok(await stillAlive(ctx.app));
  });

  test("course with no notes → 400 'Upload notes first'", async () => {
    const empty = await newCourse(ctx.app, "Empty");
    const r = await post({ mc: 3 }, empty);
    assert.equal(r.status, 400);
    assert.match(r.data.error, /no notes/i);
  });

  test("unknown / invalid / traversal course ids → 404 on every quiz route", async () => {
    const qid = crypto.randomUUID();
    for (const c of [crypto.randomUUID(), "nope", "..%2F..%2Fetc", "%2e%2e"]) {
      const base = `/api/courses/${c}/quizzes`;
      for (const [m, u, b] of [["GET", base], ["POST", base, { mc: 1 }], ["GET", `${base}/${qid}`], ["PUT", `${base}/${qid}/responses`, { questionId: qid, choiceIndex: 0 }],
        ["POST", `${base}/${qid}/submit`], ["POST", `${base}/${qid}/retake`], ["PATCH", `${base}/${qid}`, { name: "x" }], ["DELETE", `${base}/${qid}`]] as [string, string, unknown?][]) {
        const r = await api(ctx.app, m, u, b);
        assert.equal(r.status, 404, `${m} ${u} → ${r.status} ${JSON.stringify(r.data)}`);
      }
    }
  });

  test("unknown / invalid quiz ids → 404 (never 500)", async () => {
    for (const q of [crypto.randomUUID(), "nope", "..%2F..%2Fcourse", "%00"]) {
      for (const [m, suffix, b] of [["GET", ""], ["PUT", "/responses", { questionId: crypto.randomUUID(), choiceIndex: 0 }], ["POST", "/submit"], ["POST", "/retake"], ["PATCH", "", { name: "x" }], ["DELETE", ""]] as [string, string, unknown?][]) {
        const r = await api(ctx.app, m, qurl(ctx, q) + suffix, b);
        assert.equal(r.status, 404, `${m} ${q}${suffix} → ${r.status} ${JSON.stringify(r.data)}`);
      }
    }
  });

  test("noteIds: foreign ids mixed with a real one → only the real note is used", async () => {
    const { quiz } = await makeQuiz(ctx, { mc: 1, noteIds: [crypto.randomUUID(), ctx.noteId, ctx.noteId] });
    assert.equal(quiz.status, "ready");
    assert.deepEqual(quiz.settings.noteIds, [ctx.noteId]);
  });
});

describe("names, rename, delete", () => {
  test("default names count up and are never duplicated (also after deleting one)", async () => {
    const course = await newCourse(ctx.app, "Names");
    const { upload } = await import("./helpers/upload.ts");
    await upload(ctx.app, course, "a.md", "# A\nfact a");
    const make = async () => {
      const r = await post({ mc: 1 }, course);
      await waitQuiz(ctx, r.data.id, 15000, course);
      return r.data;
    };
    const q1 = await make();
    const q2 = await make();
    const q3 = await make();
    assert.deepEqual([q1.name, q2.name, q3.name], ["Quiz 1", "Quiz 2", "Quiz 3"]);
    await api(ctx.app, "PATCH", qurl(ctx, q1.id, course), { name: "Quiz 4" });
    const q4 = await make();
    await api(ctx.app, "DELETE", qurl(ctx, q2.id, course));
    const q5 = await make();
    const all = (await api(ctx.app, "GET", qurl(ctx, "", course))).data.map((q: any) => q.name.toLowerCase());
    assert.equal(new Set(all).size, all.length, `duplicate names: ${all}`);
    assert.notEqual(q4.name, "Quiz 4");
    assert.ok(q5.name);
  });

  test("rename: trims, 60 chars ok, 61 rejected, emoji counted as one, empty/whitespace/non-string rejected", async () => {
    const { id } = await makeQuiz(ctx, { mc: 1 });
    const patch = (name: unknown) => api(ctx.app, "PATCH", qurl(ctx, id), { name });
    assert.equal((await patch("  My   quiz  ")).data.name, "My quiz");
    assert.equal((await patch("a".repeat(60))).status, 200);
    assert.equal((await patch("a".repeat(61))).status, 400);
    assert.equal((await patch("😀".repeat(60))).status, 200);
    for (const bad of ["", "   ", null, 5, ["x"], { a: 1 }]) assert.equal((await patch(bad)).status, 400, JSON.stringify(bad));
    const r = await api(ctx.app, "GET", qurl(ctx, id));
    assert.equal(r.data.name, "😀".repeat(60));
    assert.equal(r.data.questions[0].answerIndex, undefined, "rename must not leak answers");
  });

  test("delete twice → 200 then 404; damaged file can still be deleted", async () => {
    const { id } = await makeQuiz(ctx, { mc: 1 });
    assert.equal((await api(ctx.app, "DELETE", qurl(ctx, id))).status, 200);
    assert.equal((await api(ctx.app, "DELETE", qurl(ctx, id))).status, 404);
    const { id: id2 } = await makeQuiz(ctx, { mc: 1 });
    await fs.writeFile(`${ctx.app.dataDir}/courses/${ctx.courseId}/quizzes/${id2}.json`, "{ not json");
    const g = await api(ctx.app, "GET", qurl(ctx, id2));
    assert.equal(g.status, 500);
    assert.match(g.data.error, /damaged/);
    assert.equal((await api(ctx.app, "GET", qurl(ctx))).status, 200, "a damaged file must not break the list");
    assert.equal((await api(ctx.app, "DELETE", qurl(ctx, id2))).status, 200);
  });

  test("a quiz file missing fields (no name/createdAt) does not break the list or new quizzes", async () => {
    const id = crypto.randomUUID();
    await fs.writeFile(`${ctx.app.dataDir}/courses/${ctx.courseId}/quizzes/${id}.json`, JSON.stringify({ id, questions: [], responses: [] }));
    assert.equal((await api(ctx.app, "GET", qurl(ctx))).status, 200);
    const r = await post({ mc: 1 });
    assert.equal(r.status, 202, JSON.stringify(r.data));
    await waitQuiz(ctx, r.data.id);
    await fs.rm(`${ctx.app.dataDir}/courses/${ctx.courseId}/quizzes/${id}.json`);
  });
});
