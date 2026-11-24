// Slice 3: Stop mid-answer, model failures mid-answer, one answer at a time per chat,
// deleting a chat/course while its answer streams, and bad question bodies.
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { api, startApp, tokensOf, type App } from "./helpers/app.ts";
import { startFakeModel, waitFor } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive } from "./helpers/upload.ts";
import { addNote, ask, getChat, newChat } from "./helpers/chat.ts";

let model: Awaited<ReturnType<typeof startFakeModel>>;
let app: App;
let course: string;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msgs = async (chatId: string, c = course) => (await getChat(app, c, chatId)).data.messages ?? [];

before(async () => {
  model = await startFakeModel();
  app = await startApp({ modelUrl: model.url, idleMs: 1500 });
  course = await newCourse(app, "Physics");
  await addNote(app, course, "motion.txt", "Velocity is speed with a direction.\nAcceleration is change of velocity.\n");
});
after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

/** Starts a question and resolves once `n` token events have arrived. Returns the abort controller. */
async function startStreaming(chatId: string, q: string, n = 3, c = course) {
  const ctrl = new AbortController();
  const res = await fetch(`${app.base}/api/courses/${c}/chats/${chatId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: q }),
    signal: ctrl.signal,
  });
  const reader = res.body!.getReader();
  let text = "";
  while ((text.match(/"type":"token"/g) ?? []).length < n) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  return { ctrl, reader, status: res.status, text };
}

describe("Stop and model failures", () => {
  test("Stop mid-answer saves the partial answer with its sources", async () => {
    const chat = await newChat(app, course);
    const s = await startStreaming(chat.id, "velocity scenario:slow", 3);
    s.ctrl.abort();
    assert.ok(await waitFor(() => !!model.last("slow")?.closed), "model request is cancelled");
    await sleep(200);
    const saved = await msgs(chat.id);
    assert.equal(saved.length, 2);
    assert.match(saved[1].content, /^(tok )+/);
    assert.ok(saved[1].sources.length >= 1);
    // busy flag released: next question works
    const next = await ask(app, course, chat.id, "velocity again");
    assert.equal(next.events.at(-1)!.type, "done");
  });

  for (const [scenario, partial] of [["stream-error", "partial "], ["garbage", "ok "], ["cut-off", "Half "], ["hang-after-headers", "first "]] as const) {
    test(`model fails mid-answer (${scenario}): error event, partial saved, chat still usable`, async () => {
      const chat = await newChat(app, course);
      const { events } = await ask(app, course, chat.id, `velocity scenario:${scenario}`);
      assert.equal(events[0].type, "sources");
      assert.equal(events.at(-1)!.type, "error");
      assert.ok(typeof events.at(-1)!.error === "string" && events.at(-1)!.error.length > 0);
      assert.equal(tokensOf(events), partial);
      const saved = await msgs(chat.id);
      assert.equal(saved.length, 2);
      assert.equal(saved[1].content, partial);
      const next = await ask(app, course, chat.id, "velocity");
      assert.equal(next.events.at(-1)!.type, "done", "busy flag must be released after a failure");
      assert.equal((await msgs(chat.id)).length, 4);
    });
  }

  test("model down before any token (http500, hang): error event, question kept, no empty answer", async () => {
    for (const scenario of ["http500", "hang"]) {
      const chat = await newChat(app, course);
      const { events } = await ask(app, course, chat.id, `velocity scenario:${scenario}`);
      assert.equal(events.at(-1)!.type, "error", scenario);
      const saved = await msgs(chat.id);
      assert.deepEqual(saved.map((m: any) => m.role), ["user"], scenario);
    }
  });

  test("an empty model reply: 'done' must not point at a message that doesn't exist", async () => {
    for (const scenario of ["empty", "blank"]) {
      const chat = await newChat(app, course);
      const { events } = await ask(app, course, chat.id, `velocity scenario:${scenario}`);
      const last = events.at(-1)!;
      const saved = await msgs(chat.id);
      if (last.type === "done") {
        assert.ok(saved.some((m: any) => m.id === last.messageId), `${scenario}: done.messageId ${last.messageId} is not in the chat`);
      } else assert.equal(last.type, "error");
    }
  });
});

describe("one answer at a time", () => {
  test("a second question in the same chat gets 409 JSON; another chat works meanwhile", async () => {
    const a = await newChat(app, course);
    const b = await newChat(app, course);
    const s = await startStreaming(a.id, "velocity scenario:slow", 2);
    const second = await api(app, "POST", `/api/courses/${course}/chats/${a.id}/messages`, { content: "again" });
    assert.equal(second.status, 409);
    assert.ok(isJsonError(second));
    const other = await ask(app, course, b.id, "acceleration");
    assert.equal(other.events.at(-1)!.type, "done");
    s.ctrl.abort();
    await sleep(200);
    // The rejected question must not be saved.
    assert.ok(!(await msgs(a.id)).some((m: any) => m.content === "again"));
  });

  test("deleting a chat while it streams: no resurrection after the answer ends", async () => {
    const chat = await newChat(app, course);
    const s = await startStreaming(chat.id, "velocity scenario:slow-finite", 1);
    const del = await api(app, "DELETE", `/api/courses/${course}/chats/${chat.id}`);
    assert.equal(del.status, 200);
    // let the 8-token answer finish on the server
    while (!(await s.reader.read()).done);
    await sleep(100);
    assert.equal((await getChat(app, course, chat.id)).status, 404);
    const list = (await api(app, "GET", `/api/courses/${course}/chats`)).data;
    assert.ok(!list.some((c: any) => c.id === chat.id));
    assert.ok(await stillAlive(app));
  });

  test("deleting the course while an answer streams leaves no orphan folder", async () => {
    const c = await newCourse(app, "Doomed");
    await addNote(app, c, "d.txt", "Velocity notes here.\n");
    const chat = await newChat(app, c);
    const s = await startStreaming(chat.id, "velocity scenario:slow-finite", 1, c);
    assert.equal((await api(app, "DELETE", `/api/courses/${c}`)).status, 200);
    while (!(await s.reader.read()).done);
    await sleep(100);
    await assert.rejects(fs.stat(path.join(app.dataDir, "courses", c)), "course folder came back");
    assert.equal((await getChat(app, c, chat.id)).status, 404);
  });
});

describe("question validation", () => {
  const url = (chatId: string) => `/api/courses/${course}/chats/${chatId}/messages`;

  test("4,000 chars is accepted, 4,001 is rejected with 400 and nothing saved", async () => {
    const chat = await newChat(app, course);
    const ok = await ask(app, course, chat.id, "v".repeat(4000));
    assert.equal(ok.res.status, 200);
    const tooLong = await api(app, "POST", url(chat.id), { content: "v".repeat(4001) });
    assert.equal(tooLong.status, 400);
    assert.ok(isJsonError(tooLong));
    assert.equal((await msgs(chat.id)).length, 2);
  });

  test("missing, empty, whitespace, wrong-type and garbage bodies get 400 JSON", async () => {
    const chat = await newChat(app, course);
    for (const body of [{}, { content: "" }, { content: "   \n\t " }, { content: 42 }, { content: ["a"] }, { content: null }, null]) {
      const r = await api(app, "POST", url(chat.id), body ?? undefined);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.ok(isJsonError(r));
    }
    const bad = await api(app, "POST", url(chat.id), undefined, "{not json");
    assert.equal(bad.status, 400);
    assert.equal((await msgs(chat.id)).length, 0);
  });

  test("unknown / non-UUID / ../ chat ids and unknown courses get 404 JSON", async () => {
    for (const id of ["00000000-0000-0000-0000-000000000000", "nope", "..%2F..%2Fcourses", "%2e%2e"]) {
      const r = await api(app, "POST", url(id), { content: "hi" });
      assert.equal(r.status, 404, id);
      assert.ok(isJsonError(r));
    }
    const chat = await newChat(app, course);
    const other = await newCourse(app, "Other");
    const r = await api(app, "POST", `/api/courses/${other}/chats/${chat.id}/messages`, { content: "hi" });
    assert.equal(r.status, 404, "a chat id from another course must not work");
    assert.ok(await stillAlive(app));
  });
});
