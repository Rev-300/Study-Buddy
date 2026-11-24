// Slice 3: chats CRUD (titles, ids, deleted course, corrupt files), the excerpt endpoint,
// search index rebuilds when notes change, and requests racing each other.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, type App } from "./helpers/app.ts";
import { startFakeModel } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive } from "./helpers/upload.ts";
import { addNote, ask, getChat, newChat } from "./helpers/chat.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
const chats = (c = course) => `/api/courses/${c}/chats`;

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url });
  course = await newCourse(app, "History");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

describe("chat titles", () => {
  test("default title, trimming, 80 ok / 81 rejected (emoji count as one), bad titles 400", async () => {
    assert.equal((await newChat(app, course)).title, "New chat");
    assert.equal((await newChat(app, course, "  Week   2  ")).title, "Week 2");
    assert.equal((await newChat(app, course, "x".repeat(80))).title.length, 80);
    assert.equal((await newChat(app, course, "😀".repeat(80))).title, "😀".repeat(80));
    for (const title of ["x".repeat(81), "", "   ", 5, null, ["a"]]) {
      const r = await api(app, "POST", chats(), { title });
      assert.equal(r.status, 400, JSON.stringify(title));
      assert.ok(isJsonError(r));
    }
  });

  test("rename: PATCH returns meta, bad titles 400, unknown chat 404", async () => {
    const chat = await newChat(app, course);
    const r = await api(app, "PATCH", `${chats()}/${chat.id}`, { title: " Renamed " });
    assert.equal(r.status, 200);
    assert.equal(r.data.title, "Renamed");
    assert.ok(!("messages" in r.data));
    for (const title of ["", "   ", "y".repeat(81), undefined]) {
      assert.equal((await api(app, "PATCH", `${chats()}/${chat.id}`, { title })).status, 400);
    }
    assert.equal((await api(app, "PATCH", `${chats()}/00000000-0000-0000-0000-000000000000`, { title: "a" })).status, 404);
    // a renamed chat keeps its name after the first question (no auto title over it)
    await ask(app, course, chat.id, "When did the war end?");
    assert.equal((await getChat(app, course, chat.id)).data.title, "Renamed");
  });

  test("auto title: long first question is shortened, later questions don't change it", async () => {
    const chat = await newChat(app, course);
    const q = "Why did the industrial revolution start in Britain rather than anywhere else in Europe at that time?";
    await ask(app, course, chat.id, q);
    const t1 = (await getChat(app, course, chat.id)).data.title;
    assert.ok(Array.from(t1).length <= 51 && t1.endsWith("…"), t1);
    await ask(app, course, chat.id, "and France?");
    assert.equal((await getChat(app, course, chat.id)).data.title, t1);
    const emoji = await newChat(app, course);
    await ask(app, course, emoji.id, "😀".repeat(60));
    const t2 = (await getChat(app, course, emoji.id)).data.title;
    assert.ok(!t2.includes("�") && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(t2), "no broken surrogate pairs");
  });
});

describe("ids, deleted courses, corrupt files", () => {
  test("non-UUID and ../ ids get 404 JSON on every chat route", async () => {
    for (const id of ["nope", "..%2F..%2Fcourses", "%2e%2e%2f", "00000000-0000-0000-0000-000000000000"]) {
      for (const [m, body] of [["GET"], ["PATCH", { title: "a" }], ["DELETE"]] as const) {
        const r = await api(app, m, `${chats()}/${id}`, body);
        assert.equal(r.status, 404, `${m} ${id}`);
        assert.ok(isJsonError(r));
      }
    }
    for (const c of ["nope", "..%2F..", "00000000-0000-0000-0000-000000000000"]) {
      assert.equal((await api(app, "GET", chats(c))).status, 404);
      assert.equal((await api(app, "POST", chats(c), {})).status, 404);
    }
  });

  test("a chat can't be read through another course's URL", async () => {
    const chat = await newChat(app, course);
    const other = await newCourse(app, "Other");
    assert.equal((await api(app, "GET", `${chats(other)}/${chat.id}`)).status, 404);
    assert.equal((await api(app, "DELETE", `${chats(other)}/${chat.id}`)).status, 404);
    assert.equal((await getChat(app, course, chat.id)).status, 200);
  });

  test("chats of a deleted course are gone (404) and can't be created", async () => {
    const c = await newCourse(app, "Temp");
    const chat = await newChat(app, c);
    assert.equal((await api(app, "DELETE", `/api/courses/${c}`)).status, 200);
    assert.equal((await api(app, "GET", chats(c))).status, 404);
    assert.equal((await api(app, "GET", `${chats(c)}/${chat.id}`)).status, 404);
    assert.equal((await api(app, "POST", chats(c), {})).status, 404);
    await assert.rejects(fs.stat(path.join(app.dataDir, "courses", c)));
  });

  test("a corrupt chat file: list skips it, GET/DELETE answer JSON, server stays up", async () => {
    const chat = await newChat(app, course);
    const file = path.join(app.dataDir, "courses", course, "chats", `${chat.id}.json`);
    await fs.writeFile(file, "{ this is not json");
    const list = await api(app, "GET", chats());
    assert.equal(list.status, 200);
    assert.ok(!list.data.some((c: any) => c.id === chat.id));
    const get = await api(app, "GET", `${chats()}/${chat.id}`);
    assert.ok(get.status >= 400 && isJsonError(get), `GET corrupt chat → ${get.status}`);
    const q = await api(app, "POST", `${chats()}/${chat.id}/messages`, { content: "hi" });
    assert.ok(q.status >= 400 && isJsonError(q));
    // The user can't see it in the list, but the API should still let it be removed.
    const del = await api(app, "DELETE", `${chats()}/${chat.id}`);
    assert.equal(del.status, 200, `DELETE corrupt chat → ${del.status} ${JSON.stringify(del.data)}`);
    assert.ok(await stillAlive(app));
  });
});

describe("excerpt endpoint", () => {
  test("valid chunk → text; unknown / bad / other course / removed note → 404 JSON", async () => {
    const c = await newCourse(app, "Excerpts");
    const note = await addNote(app, c, "rome.txt", "Rome was founded in 753 BC.\n");
    const chat = await newChat(app, c);
    const { events } = await ask(app, c, chat.id, "When was Rome founded?");
    const chunkId = events[0].sources[0].chunkId;
    const ok = await api(app, "GET", `/api/courses/${c}/chunks/${chunkId}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.data.fileName, "rome.txt");
    assert.match(ok.data.text, /753 BC/);
    for (const id of ["00000000-0000-0000-0000-000000000000", "nope", "..%2F..%2Fcourses.json"]) {
      const r = await api(app, "GET", `/api/courses/${c}/chunks/${id}`);
      assert.equal(r.status, 404, id);
      assert.ok(isJsonError(r));
    }
    assert.equal((await api(app, "GET", `/api/courses/${course}/chunks/${chunkId}`)).status, 404, "other course");
    assert.equal((await api(app, "DELETE", `/api/courses/${c}/notes/${note.id}`)).status, 200);
    const gone = await api(app, "GET", `/api/courses/${c}/chunks/${chunkId}`);
    assert.equal(gone.status, 404);
    assert.ok(isJsonError(gone));
    // the saved answer still has its sources (chips just say "no longer available")
    assert.equal((await getChat(app, c, chat.id)).data.messages[1].sources.length, 1);
  });
});

describe("search index follows note changes", () => {
  test("notes uploaded or removed between questions change what is found", async () => {
    const c = await newCourse(app, "Index");
    const chat = await newChat(app, c);
    assert.deepEqual((await ask(app, c, chat.id, "Byzantine empire")).events[0].sources, []);
    const note = await addNote(app, c, "byz.txt", "The Byzantine empire fell in 1453.\n");
    const found = (await ask(app, c, chat.id, "Byzantine empire")).events[0].sources;
    assert.equal(found.length, 1);
    await api(app, "DELETE", `/api/courses/${c}/notes/${note.id}`);
    assert.deepEqual((await ask(app, c, chat.id, "Byzantine empire")).events[0].sources, []);
    // re-upload under the same name: new chunk ids, old one not served
    await addNote(app, c, "byz.txt", "The Byzantine empire fell in 1453.\n");
    const again = (await ask(app, c, chat.id, "Byzantine empire")).events[0].sources;
    assert.equal(again.length, 1);
    assert.notEqual(again[0].chunkId, found[0].chunkId);
  });
});

describe("races", () => {
  test("a question and a chat delete at the same time never bring the chat back", async () => {
    for (let i = 0; i < 25; i++) {
      const chat = await newChat(app, course);
      const [, del] = await Promise.all([
        api(app, "POST", `${chats()}/${chat.id}/messages`, { content: `race ${i}` }),
        api(app, "DELETE", `${chats()}/${chat.id}`),
      ]);
      if (del.status !== 200) continue;
      await new Promise((r) => setTimeout(r, 30));
      const after = await getChat(app, course, chat.id);
      assert.equal(after.status, 404, `iteration ${i}: chat deleted (200) but came back with ${JSON.stringify(after.data.messages?.length)} messages`);
    }
  });

  test("creating chats while the course is deleted leaves no orphan folder", async () => {
    for (let i = 0; i < 10; i++) {
      const c = await newCourse(app, `Race ${i}`);
      await Promise.all([
        ...Array.from({ length: 8 }, () => api(app, "POST", chats(c), {})),
        api(app, "DELETE", `/api/courses/${c}`),
        ...Array.from({ length: 8 }, () => api(app, "POST", chats(c), {})),
      ]);
      await assert.rejects(fs.stat(path.join(app.dataDir, "courses", c)), `iteration ${i}: orphan course folder`);
    }
  });
});
