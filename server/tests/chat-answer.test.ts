// Slice 3 acceptance checks as tests: SSE order, saved sources, course isolation, separate
// histories, restart persistence, and what the prompt sent to the model contains.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { api, startApp, tokensOf, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { newCourse } from "./helpers/upload.ts";
import { addNote, ask, getChat, lastPrompt, newChat, para, tagsIn } from "./helpers/chat.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let bio: string; // course A: photosynthesis notes
let chem: string; // course B: titration notes

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  bio = await newCourse(app, "Biology");
  chem = await newCourse(app, "Chemistry");
  await addNote(app, bio, "plants.txt", "Photosynthesis happens in the chloroplast.\nChlorophyll absorbs light energy.\n");
  await addNote(app, chem, "acids.txt", "Titration finds the concentration of an acid.\nPhenolphthalein turns pink in base.\n");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

describe("answer stream", () => {
  test("sources first, then tokens, then done; answer saved with the same sources", async () => {
    const chat = await newChat(app, bio);
    const { res, events } = await ask(app, bio, chat.id, "Where does photosynthesis happen?");
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.equal(events[0].type, "sources");
    assert.ok(events[0].sources.length >= 1);
    assert.equal(events.at(-1)!.type, "done");
    assert.ok(events.slice(1, -1).every((e) => e.type === "token"));
    assert.equal(tokensOf(events), "Hello world");
    const saved = (await getChat(app, bio, chat.id)).data;
    assert.equal(saved.messages.length, 2);
    const [q, a] = saved.messages;
    assert.equal(q.role, "user");
    assert.equal(q.content, "Where does photosynthesis happen?");
    assert.equal(a.role, "assistant");
    assert.equal(a.content, "Hello world");
    assert.equal(a.id, events.at(-1)!.messageId);
    assert.deepEqual(a.sources, events[0].sources);
    assert.equal(a.sources[0].fileName, "plants.txt");
    assert.equal(saved.title, "Where does photosynthesis happen?", "auto title from the first question");
  });

  test("the prompt holds the exact citation tag and excerpt text", async () => {
    const chat = await newChat(app, bio);
    const { events } = await ask(app, bio, chat.id, "What does chlorophyll absorb?");
    const prompt = lastPrompt(model.calls.at(-1));
    const s = events[0].sources[0];
    const tag = `[${s.fileName} ${s.location.kind === "lines" ? "lines" : s.location.kind} ${s.location.value}]`;
    assert.ok(prompt.includes(tag), `prompt should contain ${tag}`);
    assert.ok(prompt.includes("Chlorophyll absorbs light energy."));
    assert.ok(prompt.includes("What does chlorophyll absorb?"));
    assert.equal(model.calls.at(-1)!.body.messages[0].role, "system");
  });

  test("course A's notes never reach course B's prompt or sources", async () => {
    const chat = await newChat(app, chem);
    const { events } = await ask(app, chem, chat.id, "Explain photosynthesis and chlorophyll");
    assert.deepEqual(events[0].sources, []);
    const all = JSON.stringify(model.calls.at(-1)!.body);
    assert.ok(!all.includes("chloroplast"), "course A excerpt leaked into course B");
    assert.match(lastPrompt(model.calls.at(-1)), /none/i, "model is told there are no matching notes");
    const own = await ask(app, chem, chat.id, "What does titration find?");
    assert.ok(own.events[0].sources.every((s: any) => s.fileName === "acids.txt"));
  });

  for (const scenario of ["not-covered", "not-covered-quoted", "not-covered-bold"]) {
    test(`a 'not covered' answer is saved without sources (${scenario})`, async () => {
      const chat = await newChat(app, bio);
      const { events } = await ask(app, bio, chat.id, `photosynthesis scenario:${scenario}`);
      assert.ok(events[0].sources.length > 0, "search did find excerpts");
      const a = (await getChat(app, bio, chat.id)).data.messages[1];
      assert.match(a.content, /don't cover that/);
      assert.deepEqual(a.sources, [], "a refusal must not keep citation chips");
    });
  }

  test("fallback: words glued by symbols still find notes (longest-words retry)", async () => {
    const chat = await newChat(app, bio);
    const { events } = await ask(app, bio, chat.id, "photosynthesis+chlorophyll=???");
    assert.ok(events[0].sources.length >= 1, "retry with longest words should find plants.txt");
  });

  test("stop-word-only and punctuation-only questions don't crash and find nothing", async () => {
    const chat = await newChat(app, bio);
    for (const q of ["what is the", "?!?!...", "¿¡", "🙂🙂🙂"]) {
      const { res, events } = await ask(app, bio, chat.id, q);
      assert.equal(res.status, 200, q);
      assert.deepEqual(events[0].sources, [], q);
      assert.equal(events.at(-1)!.type, "done", q);
    }
  });
});

describe("history and excerpt limits", () => {
  test("only the last 6 history messages reach the model, without the new question twice", async () => {
    const chat = await newChat(app, bio);
    for (let i = 1; i <= 5; i++) await ask(app, bio, chat.id, `question number ${i}`);
    await ask(app, bio, chat.id, "question number 6");
    const msgs = model.calls.at(-1)!.body.messages;
    assert.equal(msgs.length, 1 + 6 + 1);
    assert.deepEqual(
      msgs.slice(1, 7).map((m: any) => m.content),
      ["question number 3", "Hello world", "question number 4", "Hello world", "question number 5", "Hello world"],
    );
    assert.ok(!msgs.slice(0, -1).some((m: any) => String(m.content).includes("question number 6")));
    assert.equal((await getChat(app, bio, chat.id)).data.messages.length, 12);
  });

  test("excerpts are capped near 6,000 chars, and every source shown was sent to the model", async () => {
    const big = await newCourse(app, "Big");
    const text = Array.from({ length: 12 }, (_, i) => para("osmosis", i, 995)).join("\n\n");
    await addNote(app, big, "osmosis.txt", text);
    const chat = await newChat(app, big);
    const { events } = await ask(app, big, chat.id, "osmosis");
    const prompt = lastPrompt(model.calls.at(-1));
    const excerptPart = prompt.slice(0, prompt.lastIndexOf("Question:"));
    assert.ok(excerptPart.length <= 6200, `excerpts were ${excerptPart.length} chars`);
    const sources = events[0].sources;
    assert.ok(sources.length >= 1 && sources.length <= 6);
    // A chip for an excerpt the model never saw is a citation the answer can't have used.
    const sent = tagsIn(prompt).length;
    assert.equal(sources.length, sent, `sources event lists ${sources.length} excerpts but only ${sent} were sent to the model`);
  });
});

describe("persistence", () => {
  test("two chats keep separate histories, and both survive a restart", async () => {
    const c1 = await newChat(app, bio);
    const c2 = await newChat(app, bio);
    await ask(app, bio, c1.id, "first chat question about chlorophyll");
    await ask(app, bio, c2.id, "second chat question about chloroplast");
    await ask(app, bio, c2.id, "follow-up in chat two");
    // chat 2's prompt must not include chat 1's question
    assert.ok(!JSON.stringify(model.calls.at(-1)!.body).includes("first chat question"));

    await app.stop();
    app = await startApp({ modelUrl: model.url, dataDir: app.dataDir });
    const a = (await getChat(app, bio, c1.id)).data;
    const b = (await getChat(app, bio, c2.id)).data;
    assert.deepEqual(a.messages.map((m: any) => m.role), ["user", "assistant"]);
    assert.deepEqual(b.messages.map((m: any) => m.role), ["user", "assistant", "user", "assistant"]);
    assert.equal(a.messages[0].content, "first chat question about chlorophyll");
    const list = (await api(app, "GET", `/api/courses/${bio}/chats`)).data;
    assert.ok(list.some((c: any) => c.id === c1.id) && list.some((c: any) => c.id === c2.id));
    assert.ok(list.every((c: any) => !("messages" in c)), "chat list should be metadata only");
    assert.equal(list[0].id, c2.id, "most recently used chat first");
  });
});
