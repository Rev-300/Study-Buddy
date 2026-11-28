// Slice 6 break-it tests: the seed with courses that already exist, look alike, or are
// seeded twice at the same time, and a sample folder where every file is broken.
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, makeTempDir } from "./helpers/app.ts";
import { ask } from "./helpers/chat.ts";
import { newCourse, upload } from "./helpers/upload.ts";
import { aiLabs, answered, put, runSeed, setupSeed, snapshot, teardownSeed, type SeedCtx } from "./helpers/seed.ts";

const MD = `# Intro\nBackpropagation sends the error backwards through the network.`;
const TXT = "Gradient descent lowers the loss step by step.";

let ctx: SeedCtx;
before(async () => {
  ctx = await setupSeed();
  await put(ctx, { "a.md": MD, "b.txt": TXT });
});
after(() => teardownSeed(ctx));
beforeEach(async () => {
  for (const c of (await api(ctx.app, "GET", "/api/courses")).data) await api(ctx.app, "DELETE", `/api/courses/${c.id}`);
});

describe("seed: existing courses", () => {
  test("existing AI Lab with its own notes and an answered chat: reused, notes kept, only missing files added, no new chat", async () => {
    const id = await newCourse(ctx.app, "AI Lab");
    await upload(ctx.app, id, "mine.md", "# Mine\nMy own notes about perceptrons.");
    await upload(ctx.app, id, "A.MD", "# Old\nAn older copy of a.md, different case.");
    const chat = (await api(ctx.app, "POST", `/api/courses/${id}/chats`, {})).data;
    await ask(ctx.app, id, chat.id, "What is a perceptron?");
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    const labs = await aiLabs(ctx.app);
    assert.equal(labs.length, 1);
    assert.equal(labs[0].id, id);
    assert.deepEqual(labs[0].notes, ["A.MD", "b.txt", "mine.md"], "a.md counts as already there (same name, other case)");
    assert.equal(labs[0].chats.length, 1);
    assert.ok(answered(labs[0].chats[0]));
  });

  test('a course named "ai lab" is left untouched (its notes stay as they are)', async () => {
    const id = await newCourse(ctx.app, "ai lab");
    await upload(ctx.app, id, "other.md", "# Other\nSomething else entirely.");
    const r = await runSeed(ctx);
    assert.equal(r.code, 0, r.out);
    const lower = (await snapshot(ctx.app)).find((c) => c.id === id)!;
    assert.deepEqual(lower.notes, ["other.md"]);
  });

  test("two seeds at the same time → still one AI Lab course with each file once", async () => {
    const [r1, r2] = await Promise.all([runSeed(ctx), runSeed(ctx)]);
    const labs = await aiLabs(ctx.app);
    assert.equal(labs.length, 1, `two parallel seeds made ${labs.length} "AI Lab" courses\n--- run 1\n${r1.out}\n--- run 2\n${r2.out}`);
    assert.deepEqual(labs[0].notes, ["a.md", "b.txt"]);
  });
});

describe("seed: every file broken", () => {
  test("model up but nothing uploaded → non-zero exit with a clear reason, and no empty example chat", async () => {
    const dir = await makeTempDir("sb-seed-broken-");
    await fs.writeFile(path.join(dir, "broken.pdf"), "%PDF-1.4 nope");
    await fs.writeFile(path.join(dir, "empty.md"), "");
    const r = await runSeed(ctx, { sample: dir });
    await fs.rm(dir, { recursive: true, force: true });
    assert.notEqual(r.code, 0, r.out);
    assert.match(r.out, /no notes|upload/i);
    const labs = await aiLabs(ctx.app);
    const chats = labs.flatMap((l) => l.chats);
    assert.equal(chats.length, 0, `seed made an example chat in a course with no notes:\n${r.out}`);
  });
});
