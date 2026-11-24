// Slice 3 re-review: tries to break the fixes (fitExcerpts, isNotCovered, empty answers,
// chat locks, damaged chat files) and the races they were meant to close.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive } from "./helpers/upload.ts";
import { addNote, ask, getChat, lastPrompt, newChat, para, tagsIn } from "./helpers/chat.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
const chatDir = (c: string) => path.join(app.dataDir, "courses", c, "chats");
async function noOrphan(c: string, i: number) {
  const dir = path.join(app.dataDir, "courses", c);
  const left = await fs.readdir(dir, { recursive: true }).catch(() => null);
  assert.equal(left, null, `iteration ${i}: orphan course folder left with ${JSON.stringify(left)}`);
}

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "Geology");
  await addNote(app, course, "rocks.txt", "Basalt is an igneous rock.\nGranite is also igneous.\n");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

describe("not-covered detection", () => {
  for (const scenario of ["not-covered-curly", "not-covered-heading"]) {
    test(`a refusal keeps no sources (${scenario})`, async () => {
      const chat = await newChat(app, course);
      const { events } = await ask(app, course, chat.id, `basalt scenario:${scenario}`);
      assert.ok(events[0].sources.length > 0);
      const a = (await getChat(app, course, chat.id)).data.messages[1];
      assert.deepEqual(a.sources, [], `${scenario}: refusal saved with ${a.sources.length} sources`);
    });
  }

  test("a real answer that merely quotes the phrase later keeps its sources", async () => {
    const chat = await newChat(app, course);
    await ask(app, course, chat.id, "basalt");
    assert.ok((await getChat(app, course, chat.id)).data.messages[1].sources.length > 0);
  });
});

describe("fitExcerpts", () => {
  test("sources = excerpts sent, for many sizes of chunk", async () => {
    for (const len of [400, 990, 1000]) {
      const c = await newCourse(app, `Fit ${len}`);
      await addNote(app, c, "big.txt", Array.from({ length: 10 }, (_, i) => para("magma", i, len)).join("\n\n"));
      const chat = await newChat(app, c);
      const { events } = await ask(app, c, chat.id, "magma");
      const prompt = lastPrompt(model.calls.at(-1));
      assert.equal(events[0].sources.length, tagsIn(prompt).length, `len ${len}`);
      assert.ok(events[0].sources.length >= 1);
      const saved = (await getChat(app, c, chat.id)).data.messages[1].sources;
      assert.deepEqual(saved, events[0].sources);
    }
  });
});

describe("empty answers", () => {
  test("empty reply → error event, question kept, next question still works", async () => {
    const chat = await newChat(app, course);
    const { events } = await ask(app, course, chat.id, "basalt scenario:empty");
    assert.equal(events.at(-1)!.type, "error");
    assert.match(events.at(-1)!.error, /empty/i);
    const next = await ask(app, course, chat.id, "granite");
    assert.equal(next.events.at(-1)!.type, "done");
    const roles = (await getChat(app, course, chat.id)).data.messages.map((m: any) => m.role);
    assert.deepEqual(roles, ["user", "user", "assistant"]);
  });
});

describe("damaged chat files", () => {
  test("damaged chat: GET 500 with a friendly message; DELETE works; then 404", async () => {
    const chat = await newChat(app, course);
    await fs.writeFile(path.join(chatDir(course), `${chat.id}.json`), "\u0000garbage");
    const get = await getChat(app, course, chat.id);
    assert.equal(get.status, 500);
    assert.match(get.data.error, /damaged/);
    assert.ok(!/position|JSON/.test(get.data.error), "no raw parse error");
    const rename = await api(app, "PATCH", `/api/courses/${course}/chats/${chat.id}`, { title: "x" });
    assert.ok(rename.status >= 400 && isJsonError(rename));
    assert.equal((await api(app, "DELETE", `/api/courses/${course}/chats/${chat.id}`)).status, 200);
    assert.equal((await getChat(app, course, chat.id)).status, 404);
    assert.equal((await api(app, "DELETE", `/api/courses/${course}/chats/${chat.id}`)).status, 404);
  });

  test("a valid-JSON chat with the wrong shape is not served or crashed on", async () => {
    for (const body of ["null", "[]", '"str"', '{"messages":"nope"}', "{}"]) {
      const chat = await newChat(app, course);
      await fs.writeFile(path.join(chatDir(course), `${chat.id}.json`), body);
      const r = await getChat(app, course, chat.id);
      assert.ok(r.status === 404 || r.status === 500, `${body} → ${r.status}`);
      assert.equal((await api(app, "DELETE", `/api/courses/${course}/chats/${chat.id}`)).status, 200, body);
    }
    assert.equal((await api(app, "GET", `/api/courses/${course}/chats`)).status, 200);
    assert.ok(await stillAlive(app));
  });
});

describe("races after the lock fixes", () => {
  test("renames racing a course delete never leave an orphan folder", async () => {
    for (let i = 0; i < 10; i++) {
      const c = await newCourse(app, `Rename race ${i}`);
      const chat = await newChat(app, c);
      const url = `/api/courses/${c}/chats/${chat.id}`;
      await Promise.all([
        ...Array.from({ length: 6 }, (_, k) => api(app, "PATCH", url, { title: `t${k}` })),
        api(app, "DELETE", `/api/courses/${c}`),
        ...Array.from({ length: 6 }, (_, k) => api(app, "PATCH", url, { title: `u${k}` })),
      ]);
      await noOrphan(c, i);
    }
  });

  test("questions racing a course delete never leave an orphan folder", async () => {
    for (let i = 0; i < 10; i++) {
      const c = await newCourse(app, `Ask race ${i}`);
      const chats = await Promise.all(Array.from({ length: 6 }, () => newChat(app, c)));
      await Promise.all([
        ...chats.map((ch) => api(app, "POST", `/api/courses/${c}/chats/${ch.id}/messages`, { content: "basalt" })),
        api(app, "DELETE", `/api/courses/${c}`),
      ]);
      await new Promise((r) => setTimeout(r, 50));
      await noOrphan(c, i);
    }
  });

  test("many deletes of one chat at once: exactly one 200, rest 404", async () => {
    const chat = await newChat(app, course);
    const rs = await Promise.all(Array.from({ length: 8 }, () => api(app, "DELETE", `/api/courses/${course}/chats/${chat.id}`)));
    assert.equal(rs.filter((r) => r.status === 200).length, 1);
    assert.ok(rs.every((r) => r.status === 200 || (r.status === 404 && isJsonError(r))));
  });
});
