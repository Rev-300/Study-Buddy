// Slice 5 (Explain simpler) break-it tests:
// - Acceptance checks: chat, quiz (mc + short), standalone { text, sources? }, SSE format, citations/excerpts, persistence, retake clearing
// - Bad/missing/huge/wrong-type inputs, invalid & ../ IDs, cross-course isolation, disallowed targets
// - Concurrency & races: 409 on same target, parallel different targets (no lost update), racing delete/retake
// - Model failures, <think> stripping, timeouts, empty/blank replies, client abort, preserving existing simpler
import { after, before, beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { once } from "node:events";
import fs from "node:fs/promises";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { api, parseSse, sse, startApp, tokensOf, type App } from "./helpers/app.ts";
import { addNote, ask, getChat, lastPrompt, newChat, para, tagsIn } from "./helpers/chat.ts";
import { waitFor } from "./helpers/fake-model.ts";
import { isJsonError, newCourse, stillAlive } from "./helpers/upload.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

type ModelCall = {
  kind: "quiz" | "grade" | "explain" | "chat";
  body: any;
  scenario: string;
  aborted: boolean;
  closed: boolean;
};

/** Unified fake OpenAI-compatible server supporting quiz JSON, grading JSON, and SSE streaming scenarios. */
async function startExplainModel() {
  const calls: ModelCall[] = [];
  let customReply: string | null = null;
  let seq = 0;

  const sseHead = (res: http.ServerResponse) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    res.flushHeaders();
  };

  async function streamPieces(res: http.ServerResponse, call: ModelCall, pieces: string[], gapMs = 0) {
    sseHead(res);
    for (const p of pieces) {
      if (call.closed) return;
      res.write(delta(p));
      if (gapMs) await sleep(gapMs);
    }
    res.end("data: [DONE]\n\n");
  }

  async function holdOpen(res: http.ServerResponse, call: ModelCall, everyMs?: number, piece = "tick ") {
    while (!call.closed) {
      await sleep(everyMs ?? 50);
      if (everyMs && !call.closed) res.write(delta(piece));
    }
  }

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let body: any = {};
    try {
      body = JSON.parse(raw);
    } catch {}
    const sys = String(body.messages?.[0]?.content ?? "");
    const last = String(body.messages?.at?.(-1)?.content ?? "");
    const kind: ModelCall["kind"] = /write exam questions/i.test(sys)
      ? "quiz"
      : /grade a student/i.test(sys)
        ? "grade"
        : /re-explain the given explanation/i.test(sys)
          ? "explain"
          : "chat";
    const scenario = /scenario:([\w-]+)/.exec(last)?.[1] ?? "default";
    const call: ModelCall = { kind, body, scenario, aborted: false, closed: false };
    calls.push(call);
    res.on("close", () => {
      call.closed = true;
      call.aborted = !res.writableFinished;
    });

    if (kind === "quiz") {
      const tags = (last.split("note excerpts:\n\n")[1] ?? "")
        .split("\n\n---\n\n")
        .map((b) => b.split("\n")[0])
        .filter((t) => t.startsWith("["));
      const mc = Number(/(\d+) multiple-choice/.exec(last)?.[1] ?? 0);
      const short = Number(/(\d+) short-answer/.exec(last)?.[1] ?? 0);
      const tag = (i: number) => tags[i % tags.length] ?? "[notes.txt lines 1-2]";
      const qs = [
        ...Array.from({ length: mc }, (_, i) => ({
          type: "mc",
          question: `MC question ${++seq}?`,
          choices: [`Right ${seq}`, `WrongA ${seq}`, `WrongB ${seq}`, `WrongC ${seq}`],
          answerIndex: 0,
          explanation: `Explanation ${seq} from ${tag(i)}.`,
          sourceTag: tag(i),
        })),
        ...Array.from({ length: short }, (_, i) => ({
          type: "short",
          question: `Short question ${++seq}?`,
          answer: `Model answer ${seq}`,
          explanation: `Short explanation ${seq} from ${tag(i)}.`,
          sourceTag: tag(i),
        })),
      ];
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ questions: qs }) } }] }));
    }

    if (kind === "grade") {
      const ids = [...last.matchAll(/^id: (\S+)/gm)].map((m) => m[1]);
      const grades = ids.map((id) => ({ id, verdict: "correct", feedback: "Good." }));
      res.writeHead(200, { "Content-Type": "application/json" });
      return void res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ grades }) } }] }));
    }

    try {
      switch (scenario) {
        case "not-covered":
          return await streamPieces(res, call, ["Your notes for this course don't cover that. Upload notes."]);
        case "not-covered-curly":
          return await streamPieces(res, call, ["**Your notes for this course don’t cover that.** Upload notes."]);
        case "think":
          return await streamPieces(res, call, ["<thi", "nk>SECRET plan</th", "ink>", "Plain ", "explanation [bio.txt lines 1-3]."]);
        case "reasoning":
          sseHead(res);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "HIDDEN" } }] })}\n\n`);
          res.write(delta("Visible simpler text"));
          return void res.end("data: [DONE]\n\n");
        case "empty":
          return await streamPieces(res, call, []);
        case "blank":
          return await streamPieces(res, call, ["   ", "\n\t"]);
        case "http500":
          res.writeHead(500, { "Content-Type": "text/plain" });
          return void res.end("boom: model crashed");
        case "stream-error":
          sseHead(res);
          res.write(delta("partial "));
          res.write(`data: ${JSON.stringify({ error: { message: "model overloaded" } })}\n\n`);
          return await holdOpen(res, call, 100);
        case "garbage":
          sseHead(res);
          res.write(delta("ok "));
          res.write("data: not-json {\n\n");
          return await holdOpen(res, call, 100);
        case "cut-off":
          sseHead(res);
          res.write(delta("Half "));
          await sleep(40);
          return void res.socket?.destroy();
        case "hang":
          return await holdOpen(res, call);
        case "hang-after-headers":
          sseHead(res);
          res.write(delta("first "));
          return await holdOpen(res, call);
        case "slow":
          return await holdOpen(res, call, 80, "tok ");
        case "slow-finite":
          return await streamPieces(res, call, ["S1 ", "S2 ", "S3 ", "S4 "], 120);
        default: {
          if (customReply !== null) return await streamPieces(res, call, [customReply]);
          const tag = tagsIn(last)[0] ?? "[notes.txt lines 1-2]";
          return await streamPieces(res, call, [
            "In plain words, ",
            `Analogy: like a solar panel ${tag}. `,
            "Example: leaves turning sunlight into sugar.",
          ]);
        }
      }
    } catch {
      res.destroy();
    }
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    calls,
    setCustomReply: (r: string | null) => {
      customReply = r;
    },
    last: (kind?: ModelCall["kind"]) => (kind ? calls.filter((c) => c.kind === kind).at(-1) : calls.at(-1)),
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

let model: Awaited<ReturnType<typeof startExplainModel>>;
let app: App;
let bio: string;
let chem: string;
let bioNote: any;
let chemNote: any;

before(async () => {
  model = await startExplainModel();
  app = await startApp({ modelUrl: model.url, idleMs: 1200 });
  bio = await newCourse(app, "Biology");
  chem = await newCourse(app, "Chemistry");
  bioNote = await addNote(
    app,
    bio,
    "bio.txt",
    "Photosynthesis converts light energy into chemical energy inside chloroplasts.\nChlorophyll is the green pigment that absorbs sunlight.\n",
  );
  chemNote = await addNote(
    app,
    chem,
    "chem.txt",
    "Titration measures acid concentration using a burette and indicator.\n",
  );
});

after(async () => {
  await app.stop();
  await model.close();
  await fs.rm(app.dataDir, { recursive: true, force: true });
});

beforeEach(() => {
  model.calls.length = 0;
  model.setCustomReply(null);
});

const explainUrl = (courseId = bio) => `/api/courses/${courseId}/explain`;
const explainSse = (body: unknown, courseId = bio, signal?: AbortSignal) => sse(app, explainUrl(courseId), body, signal);
const explainApi = (body?: unknown, courseId = bio, raw?: string) => api(app, "POST", explainUrl(courseId), body, raw);

async function makeSubmittedQuiz(courseId = bio, counts = { mc: 1, short: 1 }) {
  const created = await api(app, "POST", `/api/courses/${courseId}/quizzes`, counts);
  assert.equal(created.status, 202, JSON.stringify(created.data));
  const quizId = created.data.id as string;
  const end = Date.now() + 10_000;
  let quiz: any;
  while (Date.now() < end) {
    const r = await api(app, "GET", `/api/courses/${courseId}/quizzes/${quizId}`);
    if (r.data.status !== "generating") {
      quiz = r.data;
      break;
    }
    await sleep(30);
  }
  assert.equal(quiz.status, "ready");
  for (const q of quiz.questions) {
    await api(
      app,
      "PUT",
      `/api/courses/${courseId}/quizzes/${quizId}/responses`,
      q.type === "mc" ? { questionId: q.id, choiceIndex: 0 } : { questionId: q.id, text: "answer" },
    );
  }
  const sub = await api(app, "POST", `/api/courses/${courseId}/quizzes/${quizId}/submit`);
  assert.equal(sub.status, 200);
  return sub.data;
}

async function startExplainStream(body: unknown, courseId = bio, minTokens = 2) {
  const ctrl = new AbortController();
  const res = await fetch(`${app.base}${explainUrl(courseId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: ctrl.signal,
  });
  const reader = res.body!.getReader();
  let text = "";
  while ((text.match(/"type":"token"/g) ?? []).length < minTokens) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  return { ctrl, reader, status: res.status, text };
}

describe("acceptance: chat, quiz, and standalone explain", () => {
  test("chat message explain: SSE headers/order, excerpts+citations passed, saved in chat & survives restart", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "How does photosynthesis work?");
    const msgId = asked.events.at(-1)!.messageId as string;

    const { res, events } = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.match(res.headers.get("cache-control") ?? "", /no-cache/);
    assert.equal(events.at(-1)!.type, "done");
    assert.equal(events.at(-1)!.messageId, msgId);
    assert.ok(events.slice(0, -1).every((e) => e.type === "token"));
    const simpler = tokensOf(events);
    assert.match(simpler, /Analogy:/);
    assert.match(simpler, /Example:/);
    assert.match(simpler, /\[bio\.txt lines \d+-\d+\]/);

    const call = model.last("explain")!;
    assert.match(call.body.messages[0].content, /analogy/i);
    assert.match(call.body.messages[0].content, /example/i);
    const prompt = lastPrompt(call);
    assert.ok(prompt.includes("Photosynthesis converts light energy"));
    assert.ok(prompt.includes("[bio.txt"));
    assert.ok(prompt.includes("In plain words,") || prompt.includes("Explanation to simplify:"));

    // Persisted in chat JSON and survives server restart
    const saved = (await getChat(app, bio, chat.id)).data;
    assert.equal(saved.messages[1].simpler, simpler);

    const dataDir = app.dataDir;
    await app.stop();
    app = await startApp({ modelUrl: model.url, dataDir, idleMs: 1200 });
    const reloaded = (await getChat(app, bio, chat.id)).data;
    assert.equal(reloaded.messages[1].simpler, simpler);

    // Explain again overwrites simpler
    model.setCustomReply("Even simpler second version [bio.txt lines 1-3].");
    const again = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(tokensOf(again.events), "Even simpler second version [bio.txt lines 1-3].");
    const updated = (await getChat(app, bio, chat.id)).data;
    assert.equal(updated.messages[1].simpler, "Even simpler second version [bio.txt lines 1-3].");
  });

  test("quiz explain (MC + short): prompt has question/answer/explanation/excerpt, persists, stripped before submit, cleared on retake", async () => {
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 1 });
    const mcQ = quiz.questions.find((q: any) => q.type === "mc");
    const shortQ = quiz.questions.find((q: any) => q.type === "short");

    // Explain MC question
    const mcRes = await explainSse({ quizId: quiz.id, questionId: mcQ.id });
    assert.equal(mcRes.res.status, 200);
    assert.equal(mcRes.events.at(-1)!.type, "done");
    assert.equal(mcRes.events.at(-1)!.messageId, mcQ.id);
    const mcPrompt = lastPrompt(model.last("explain"));
    assert.ok(mcPrompt.includes(mcQ.question));
    assert.ok(mcPrompt.includes(mcQ.choices[mcQ.answerIndex]));
    assert.ok(mcPrompt.includes(mcQ.explanation));
    assert.ok(mcPrompt.includes("Photosynthesis converts light energy"));

    // Explain short question
    model.setCustomReply("Short simpler [bio.txt lines 1-3]");
    const shortRes = await explainSse({ quizId: quiz.id, questionId: shortQ.id });
    assert.equal(shortRes.events.at(-1)!.type, "done");
    assert.equal(shortRes.events.at(-1)!.messageId, shortQ.id);
    const shortPrompt = lastPrompt(model.last("explain"));
    assert.ok(shortPrompt.includes(shortQ.question));
    assert.ok(shortPrompt.includes(shortQ.answer));
    assert.ok(shortPrompt.includes(shortQ.explanation));

    // Persisted on GET /quizzes/:quizId
    const fetched = await api(app, "GET", `/api/courses/${bio}/quizzes/${quiz.id}`);
    assert.equal(fetched.data.questions.find((q: any) => q.id === mcQ.id).simpler, tokensOf(mcRes.events));
    assert.equal(fetched.data.questions.find((q: any) => q.id === shortQ.id).simpler, "Short simpler [bio.txt lines 1-3]");

    // Retake clears simpler on disk & response, and blocks explain with 409 until re-submitted
    const retaken = await api(app, "POST", `/api/courses/${bio}/quizzes/${quiz.id}/retake`);
    assert.equal(retaken.status, 200);
    assert.equal(retaken.data.status, "ready");
    for (const q of retaken.data.questions) {
      assert.equal(q.simpler, undefined);
      assert.equal(q.explanation, "");
      assert.equal(q.answerIndex, undefined);
      assert.equal(q.answer, undefined);
    }
    const rawQuiz = JSON.parse(await fs.readFile(path.join(app.dataDir, "courses", bio, "quizzes", `${quiz.id}.json`), "utf8"));
    for (const q of rawQuiz.questions) assert.equal("simpler" in q, false);

    // Even if simpler somehow existed before submit, toClient strips it while status !== "submitted"
    rawQuiz.questions[0].simpler = "SHOULD BE STRIPPED";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "quizzes", `${quiz.id}.json`), JSON.stringify(rawQuiz));
    const hidden = await api(app, "GET", `/api/courses/${bio}/quizzes/${quiz.id}`);
    assert.equal(hidden.data.questions[0].simpler, undefined);

    const blocked = await explainApi({ quizId: quiz.id, questionId: mcQ.id });
    assert.equal(blocked.status, 409);
    assert.ok(isJsonError(blocked));
  });

  test("standalone { text, sources? }: works with/without sources, ignores foreign chunks, caps excerpts, tolerates deleted note", async () => {
    // Without sources
    const plain = await explainSse({ text: "Chlorophyll absorbs red and blue light." });
    assert.equal(plain.res.status, 200);
    assert.equal(plain.events.at(-1)!.type, "done");
    assert.equal(plain.events.at(-1)!.messageId, "");
    assert.ok(!lastPrompt(model.last("explain")).includes("Note excerpts:"));

    // Get a real chunkId from bio and one from chem
    const chat = await newChat(app, bio);
    const bioAsk = await ask(app, bio, chat.id, "chlorophyll");
    const bioChunkId = bioAsk.events[0].sources[0].chunkId as string;
    const chemChat = await newChat(app, chem);
    const chemAsk = await ask(app, chem, chemChat.id, "titration");
    const chemChunkId = chemAsk.events[0].sources[0].chunkId as string;

    // With bio + foreign chem chunkId: only bio excerpt reaches prompt
    const mixed = await explainSse({
      text: "Explain chlorophyll",
      sources: [{ chunkId: bioChunkId }, { chunkId: chemChunkId }, { chunkId: bioChunkId }],
    });
    assert.equal(mixed.events.at(-1)!.type, "done");
    const prompt = lastPrompt(model.last("explain"));
    assert.ok(prompt.includes("Photosynthesis converts light energy"));
    assert.ok(!prompt.includes("Titration measures acid concentration"), "foreign course chunk must never leak");

    // Deleted note on a saved chat message: explain still succeeds cleanly using message content
    const tempCourse = await newCourse(app, "TempNote");
    const tempNote = await addNote(app, tempCourse, "temp.txt", "Mitosis divides a eukaryotic cell nucleus into two identical sets.");
    const tempChat = await newChat(app, tempCourse);
    const tempAsk = await ask(app, tempCourse, tempChat.id, "mitosis");
    const tempMsgId = tempAsk.events.at(-1)!.messageId as string;
    await api(app, "DELETE", `/api/courses/${tempCourse}/notes/${tempNote.id}`);
    const afterDel = await explainSse({ chatId: tempChat.id, messageId: tempMsgId }, tempCourse);
    assert.equal(afterDel.res.status, 200);
    assert.equal(afterDel.events.at(-1)!.type, "done");

    // Excerpt cap ~6,000 chars when many chunks are passed in sources
    const bigCourse = await newCourse(app, "BigExcerpts");
    const bigText = Array.from({ length: 12 }, (_, i) => para(`alpha${i}`, i + 1, 900)).join("\n\n");
    await addNote(app, bigCourse, "big.txt", bigText);
    const noteFile = (await fs.readdir(path.join(app.dataDir, "courses", bigCourse, "notes"))).find((f) => f.endsWith(".json"))!;
    const noteJson = JSON.parse(await fs.readFile(path.join(app.dataDir, "courses", bigCourse, "notes", noteFile), "utf8"));
    const chunkSources = noteJson.chunks.slice(0, 12).map((c: any) => ({ chunkId: c.id }));
    assert.ok(chunkSources.length >= 10);
    await explainSse({ text: "Summarize alpha", sources: chunkSources }, bigCourse);
    const bigPrompt = lastPrompt(model.last("explain"));
    assert.ok(bigPrompt.length < 7000, `expected capped excerpts, got ${bigPrompt.length} chars`);
  });
});

describe("input validation, IDs, isolation, and disallowed targets", () => {
  test("invalid / unknown / traversal courseId → 404 JSON", async () => {
    for (const c of [crypto.randomUUID(), "nope", "..%2F..%2Fetc", "%2e%2e"]) {
      const r = await explainApi({ text: "hello" }, c);
      assert.equal(r.status, 404, c);
      assert.ok(isJsonError(r));
    }
  });

  test("bad JSON / array / primitive / missing body → 400 JSON", async () => {
    assert.equal((await explainApi(undefined, bio, "{bad")).status, 400);
    assert.equal((await explainApi([1, 2])).status, 400);
    assert.equal((await explainApi(undefined)).status, 400);
    assert.equal((await explainApi(undefined, bio, '"string"')).status, 400);
    assert.equal((await explainApi(undefined, bio, "123")).status, 400);
    assert.equal((await explainApi(undefined, bio, "null")).status, 400);
    assert.ok(await stillAlive(app));
  });

  test("mixing chat/quiz modes or partial IDs → 400 JSON", async () => {
    const id = crypto.randomUUID();
    const cases: unknown[] = [
      { chatId: id, quizId: id },
      { chatId: id, messageId: id, quizId: id, questionId: id },
      { messageId: id, questionId: id },
      { chatId: id },
      { messageId: id },
      { chatId: 123, messageId: id },
      { chatId: id, messageId: null },
      { quizId: id },
      { questionId: id },
      { quizId: 123, questionId: id },
      { quizId: id, questionId: true },
    ];
    for (const body of cases) {
      const r = await explainApi(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.ok(isJsonError(r));
    }
  });

  test("invalid / unknown / ../ chatId, messageId, quizId, questionId & cross-course → 404 JSON", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 0 });
    const qId = quiz.questions[0].id as string;

    const badIds = [crypto.randomUUID(), "nope", "../../etc", "../chat", "%00"];
    for (const bad of badIds) {
      assert.equal((await explainApi({ chatId: bad, messageId: msgId })).status, 404, `chatId=${bad}`);
      assert.equal((await explainApi({ chatId: chat.id, messageId: bad })).status, 404, `msgId=${bad}`);
      assert.equal((await explainApi({ quizId: bad, questionId: qId })).status, 404, `quizId=${bad}`);
      assert.equal((await explainApi({ quizId: quiz.id, questionId: bad })).status, 404, `qId=${bad}`);
    }
    // Cross-course isolation
    assert.equal((await explainApi({ chatId: chat.id, messageId: msgId }, chem)).status, 404);
    assert.equal((await explainApi({ quizId: quiz.id, questionId: qId }, chem)).status, 404);
  });

  test("disallowed chat targets: user message, 'not covered', empty assistant message → 400, model untouched", async () => {
    const chat = await newChat(app, bio);
    await ask(app, bio, chat.id, "photosynthesis");
    await ask(app, bio, chat.id, "photosynthesis scenario:not-covered");
    await ask(app, bio, chat.id, "photosynthesis scenario:not-covered-curly");
    const saved = (await getChat(app, bio, chat.id)).data;
    const userMsg = saved.messages.find((m: any) => m.role === "user");
    const notCoveredMsgs = saved.messages.filter((m: any) => m.role === "assistant" && /don['’]t cover/.test(m.content));
    assert.equal(notCoveredMsgs.length, 2);

    model.calls.length = 0;
    assert.equal((await explainApi({ chatId: chat.id, messageId: userMsg.id })).status, 400);
    for (const m of notCoveredMsgs) {
      assert.equal((await explainApi({ chatId: chat.id, messageId: m.id })).status, 400);
    }

    // Inject an empty-content assistant message directly in chat JSON
    const emptyMsgId = crypto.randomUUID();
    saved.messages.push({ id: emptyMsgId, role: "assistant", content: "   \n", createdAt: new Date().toISOString() });
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(saved));
    assert.equal((await explainApi({ chatId: chat.id, messageId: emptyMsgId })).status, 400);
    assert.equal(model.calls.filter((c) => c.kind === "explain").length, 0);
  });

  test("disallowed quiz states: generating / ready / failed → 409", async () => {
    const created = await api(app, "POST", `/api/courses/${bio}/quizzes`, { mc: 1 });
    const quizId = created.data.id as string;
    const end = Date.now() + 10_000;
    let quiz: any;
    while (Date.now() < end) {
      quiz = (await api(app, "GET", `/api/courses/${bio}/quizzes/${quizId}`)).data;
      if (quiz.status !== "generating") break;
      await sleep(30);
    }
    const qId = quiz.questions[0].id;
    assert.equal((await explainApi({ quizId, questionId: qId })).status, 409);

    // Inject failed / generating states on disk
    const file = path.join(app.dataDir, "courses", bio, "quizzes", `${quizId}.json`);
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    for (const st of ["generating", "failed"]) {
      raw.status = st;
      await fs.writeFile(file, JSON.stringify(raw));
      assert.equal((await explainApi({ quizId, questionId: qId })).status, 409, `status=${st}`);
    }
  });

  test("standalone text & sources validation: empty, non-string, 12k boundary, huge, >20 sources, bad chunkId", async () => {
    for (const bad of [{}, { text: "" }, { text: "  \n\t" }, { text: 123 }, { text: null }, { text: ["a"] }, { text: { a: 1 } }]) {
      assert.equal((await explainApi(bad)).status, 400, JSON.stringify(bad));
    }
    // 12,001 chars & 500,000 chars rejected; 12,000 accepted
    assert.equal((await explainApi({ text: "a".repeat(12_001) })).status, 400);
    assert.equal((await explainApi({ text: "a".repeat(500_000) })).status, 400);
    const exact = await explainSse({ text: "a".repeat(12_000) });
    assert.equal(exact.res.status, 200);
    assert.equal(exact.events.at(-1)!.type, "done");

    // Sources validation
    const validId = crypto.randomUUID();
    const badSources: unknown[] = [
      "abc", null, 123, {},
      Array.from({ length: 21 }, () => ({ chunkId: validId })),
      ["not-an-obj"],
      [null],
      [[]],
      [{ chunkId: "not-uuid" }],
      [{ chunkId: "../etc" }],
      [{}],
    ];
    for (const sources of badSources) {
      assert.equal((await explainApi({ text: "ok", sources })).status, 400, JSON.stringify(sources).slice(0, 60));
    }
    const twenty = await explainSse({ text: "ok", sources: Array.from({ length: 20 }, () => ({ chunkId: validId })) });
    assert.equal(twenty.res.status, 200);

    // Unsupported methods on /explain → 404 JSON
    assert.equal((await api(app, "GET", explainUrl())).status, 404);
    assert.equal((await api(app, "DELETE", explainUrl())).status, 404);
  });
});

describe("concurrency and races", () => {
  test("two concurrent explains on the SAME chat message → 409 JSON, then works after finish", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const saved = (await getChat(app, bio, chat.id)).data;
    saved.messages[1].content = "Chlorophyll absorbs light scenario:slow";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(saved));

    const s = await startExplainStream({ chatId: chat.id, messageId: msgId }, bio, 2);
    const dup = await explainApi({ chatId: chat.id, messageId: msgId });
    assert.equal(dup.status, 409);
    assert.ok(isJsonError(dup));
    s.ctrl.abort();
    await waitFor(() => !!model.last("explain")?.closed);
    await sleep(150);

    // Busy key released; explain works again
    saved.messages[1].content = "Chlorophyll absorbs light";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(saved));
    const next = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(next.events.at(-1)!.type, "done");
  });

  test("two concurrent explains on the SAME quiz question → 409 JSON", async () => {
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 0 });
    const qId = quiz.questions[0].id;
    const file = path.join(app.dataDir, "courses", bio, "quizzes", `${quiz.id}.json`);
    const raw = JSON.parse(await fs.readFile(file, "utf8"));
    raw.questions[0].explanation = "Slow explanation scenario:slow";
    await fs.writeFile(file, JSON.stringify(raw));

    const s = await startExplainStream({ quizId: quiz.id, questionId: qId }, bio, 2);
    const dup = await explainApi({ quizId: quiz.id, questionId: qId });
    assert.equal(dup.status, 409);
    s.ctrl.abort();
    await waitFor(() => !!model.last("explain")?.closed);
    await sleep(150);
  });

  test("concurrent explains on DIFFERENT messages in the same chat and DIFFERENT quiz questions save both (no lost update)", async () => {
    const chat = await newChat(app, bio);
    const a1 = await ask(app, bio, chat.id, "photosynthesis");
    const a2 = await ask(app, bio, chat.id, "chlorophyll");
    const m1 = a1.events.at(-1)!.messageId as string;
    const m2 = a2.events.at(-1)!.messageId as string;

    const savedChat = (await getChat(app, bio, chat.id)).data;
    savedChat.messages.find((m: any) => m.id === m1).content = "First answer scenario:slow-finite";
    savedChat.messages.find((m: any) => m.id === m2).content = "Second answer scenario:slow-finite";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(savedChat));

    const [r1, r2] = await Promise.all([
      explainSse({ chatId: chat.id, messageId: m1 }),
      explainSse({ chatId: chat.id, messageId: m2 }),
    ]);
    assert.equal(r1.events.at(-1)!.type, "done");
    assert.equal(r2.events.at(-1)!.type, "done");
    const afterChat = (await getChat(app, bio, chat.id)).data;
    assert.equal(afterChat.messages.find((m: any) => m.id === m1).simpler, "S1 S2 S3 S4 ");
    assert.equal(afterChat.messages.find((m: any) => m.id === m2).simpler, "S1 S2 S3 S4 ");

    // Same for two quiz questions concurrently
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 1 });
    const [q1, q2] = quiz.questions;
    const [qr1, qr2] = await Promise.all([
      explainSse({ quizId: quiz.id, questionId: q1.id }),
      explainSse({ quizId: quiz.id, questionId: q2.id }),
    ]);
    assert.equal(qr1.events.at(-1)!.type, "done");
    assert.equal(qr2.events.at(-1)!.type, "done");
    const afterQuiz = (await api(app, "GET", `/api/courses/${bio}/quizzes/${quiz.id}`)).data;
    assert.ok(afterQuiz.questions[0].simpler.length > 0);
    assert.ok(afterQuiz.questions[1].simpler.length > 0);
  });

  test("explain racing with chat delete / quiz delete / course delete leaves no resurrected files", async () => {
    // Chat delete race
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const saved = (await getChat(app, bio, chat.id)).data;
    saved.messages[1].content = "Answer scenario:slow-finite";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(saved));

    const s1 = explainSse({ chatId: chat.id, messageId: msgId });
    await sleep(60);
    assert.equal((await api(app, "DELETE", `/api/courses/${bio}/chats/${chat.id}`)).status, 200);
    await s1;
    assert.equal((await getChat(app, bio, chat.id)).status, 404);

    // Quiz delete race
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 0 });
    const qFile = path.join(app.dataDir, "courses", bio, "quizzes", `${quiz.id}.json`);
    const qRaw = JSON.parse(await fs.readFile(qFile, "utf8"));
    qRaw.questions[0].explanation = "Exp scenario:slow-finite";
    await fs.writeFile(qFile, JSON.stringify(qRaw));
    const s2 = explainSse({ quizId: quiz.id, questionId: qRaw.questions[0].id });
    await sleep(60);
    assert.equal((await api(app, "DELETE", `/api/courses/${bio}/quizzes/${quiz.id}`)).status, 200);
    await s2;
    assert.equal((await api(app, "GET", `/api/courses/${bio}/quizzes/${quiz.id}`)).status, 404);

    // Course delete race
    const cTemp = await newCourse(app, "Doomed");
    await addNote(app, cTemp, "n.txt", "Some fact");
    const cChat = await newChat(app, cTemp);
    const cAsk = await ask(app, cTemp, cChat.id, "fact");
    const cMsgId = cAsk.events.at(-1)!.messageId as string;
    const cSaved = (await getChat(app, cTemp, cChat.id)).data;
    cSaved.messages[1].content = "Fact scenario:slow-finite";
    await fs.writeFile(path.join(app.dataDir, "courses", cTemp, "chats", `${cChat.id}.json`), JSON.stringify(cSaved));
    const s3 = explainSse({ chatId: cChat.id, messageId: cMsgId }, cTemp);
    await sleep(60);
    assert.equal((await api(app, "DELETE", `/api/courses/${cTemp}`)).status, 200);
    await s3;
    const exists = await fs.access(path.join(app.dataDir, "courses", cTemp)).then(() => true, () => false);
    assert.equal(exists, false, "deleted course folder must not come back");
  });

  test("explain racing with quiz retake does NOT write simpler onto the retaken quiz", async () => {
    const quiz = await makeSubmittedQuiz(bio, { mc: 1, short: 0 });
    const qId = quiz.questions[0].id;
    const qFile = path.join(app.dataDir, "courses", bio, "quizzes", `${quiz.id}.json`);
    const qRaw = JSON.parse(await fs.readFile(qFile, "utf8"));
    qRaw.questions[0].explanation = "Exp scenario:slow-finite";
    await fs.writeFile(qFile, JSON.stringify(qRaw));

    const explainPromise = explainSse({ quizId: quiz.id, questionId: qId });
    await sleep(80);
    const retaken = await api(app, "POST", `/api/courses/${bio}/quizzes/${quiz.id}/retake`);
    assert.equal(retaken.status, 200);
    await explainPromise;

    const after = JSON.parse(await fs.readFile(qFile, "utf8"));
    assert.equal(after.status, "ready");
    assert.equal("simpler" in after.questions[0], false, "simpler from stale explain must not land on retaken quiz");
  });
});

describe("model failures, think filter, timeouts, and aborts", () => {
  test("<think> and reasoning_content are stripped from SSE tokens and saved simpler", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const saved = (await getChat(app, bio, chat.id)).data;
    saved.messages[1].content = "Answer scenario:think";
    await fs.writeFile(path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`), JSON.stringify(saved));

    const r1 = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(tokensOf(r1.events), "Plain explanation [bio.txt lines 1-3].");
    assert.ok(!tokensOf(r1.events).includes("SECRET"));
    assert.equal((await getChat(app, bio, chat.id)).data.messages[1].simpler, "Plain explanation [bio.txt lines 1-3].");

    const r2 = await explainSse({ text: "Explain scenario:reasoning" });
    assert.equal(tokensOf(r2.events), "Visible simpler text");
  });

  test("model HTTP 500, hang timeout, stream-error, garbage, cut-off, hang-after-headers, empty, blank", async () => {
    for (const scenario of ["http500", "hang", "empty", "blank"]) {
      const r = await explainSse({ text: `Explain scenario:${scenario}` });
      assert.equal(r.res.status, 200, scenario);
      assert.equal(r.events.at(-1)!.type, "error", `${scenario} must end with error`);
      assert.ok(typeof r.events.at(-1)!.error === "string" && r.events.at(-1)!.error.length > 0);
    }

    for (const [scenario, partial] of [
      ["stream-error", "partial "],
      ["garbage", "ok "],
      ["cut-off", "Half "],
      ["hang-after-headers", "first "],
    ] as const) {
      const r = await explainSse({ text: `Explain scenario:${scenario}` });
      assert.equal(tokensOf(r.events), partial, scenario);
      assert.equal(r.events.at(-1)!.type, "error", scenario);
    }
    assert.ok(await stillAlive(app));
  });

  test("model completely down (unreachable port) → SSE error event, server stays up", async () => {
    const srv = http.createServer();
    srv.listen(0, "127.0.0.1");
    await once(srv, "listening");
    const deadPort = (srv.address() as AddressInfo).port;
    await new Promise((r) => srv.close(r));

    const downApp = await startApp({ modelUrl: `http://127.0.0.1:${deadPort}/v1`, idleMs: 1200 });
    try {
      const c = await newCourse(downApp, "Down");
      const r = await sse(downApp, `/api/courses/${c}/explain`, { text: "Explain photosynthesis" });
      assert.equal(r.events.at(-1)!.type, "error");
      assert.match(r.events.at(-1)!.error, /reach|failed/i);
      assert.ok(await stillAlive(downApp));
    } finally {
      await downApp.stop();
      await fs.rm(downApp.dataDir, { recursive: true, force: true });
    }
  });

  test("failed regenerate (http500 / empty / blank / early abort) preserves existing simpler on disk", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;

    const first = await explainSse({ chatId: chat.id, messageId: msgId });
    const originalSimpler = tokensOf(first.events);
    assert.ok(originalSimpler.length > 0);

    for (const scenario of ["http500", "empty", "blank"]) {
      const chatFile = path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`);
      const c = JSON.parse(await fs.readFile(chatFile, "utf8"));
      c.messages[1].content = `Answer scenario:${scenario}`;
      await fs.writeFile(chatFile, JSON.stringify(c));

      const r = await explainSse({ chatId: chat.id, messageId: msgId });
      assert.equal(r.events.at(-1)!.type, "error");
      assert.equal((await getChat(app, bio, chat.id)).data.messages[1].simpler, originalSimpler, `${scenario} must keep existing simpler`);
    }

    // Abort before any token arrives (hang) preserves existing simpler & releases busy
    const chatFile = path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`);
    const c = JSON.parse(await fs.readFile(chatFile, "utf8"));
    c.messages[1].content = "Answer scenario:hang";
    await fs.writeFile(chatFile, JSON.stringify(c));
    const ctrl = new AbortController();
    const pending = explainSse({ chatId: chat.id, messageId: msgId }, bio, ctrl.signal).catch(() => {});
    await waitFor(() => model.last("explain")?.scenario === "hang");
    ctrl.abort();
    await pending;
    await waitFor(() => !!model.last("explain")?.closed);
    await sleep(100);
    assert.equal((await getChat(app, bio, chat.id)).data.messages[1].simpler, originalSimpler);

    // Busy lock released
    c.messages[1].content = "Answer normal";
    await fs.writeFile(chatFile, JSON.stringify(c));
    const ok = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(ok.events.at(-1)!.type, "done");
  });

  test("client abort mid-stream aborts model, saves partial tokens, and releases busy lock", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const chatFile = path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`);
    const c = JSON.parse(await fs.readFile(chatFile, "utf8"));
    c.messages[1].content = "Answer scenario:slow";
    await fs.writeFile(chatFile, JSON.stringify(c));

    const s = await startExplainStream({ chatId: chat.id, messageId: msgId }, bio, 3);
    s.ctrl.abort();
    assert.ok(await waitFor(() => !!model.last("explain")?.closed), "model request must be aborted");
    await sleep(150);

    const saved = (await getChat(app, bio, chat.id)).data;
    assert.match(saved.messages[1].simpler, /^(tok )+/);

    // Busy lock released
    c.messages[1].content = "Normal answer";
    await fs.writeFile(chatFile, JSON.stringify(c));
    const next = await explainSse({ chatId: chat.id, messageId: msgId });
    assert.equal(next.events.at(-1)!.type, "done");
  });

  test("regression: mid-stream chat error returns saved messageId (while empty error omits it) and explain persists on it", async () => {
    const chat = await newChat(app, bio);
    const partialAsk = await ask(app, bio, chat.id, "photosynthesis scenario:stream-error");
    const errEv = partialAsk.events.at(-1)!;
    assert.equal(errEv.type, "error");
    assert.ok(typeof errEv.messageId === "string" && errEv.messageId.length > 0, "saved partial answer must emit messageId");

    const explained = await explainSse({ chatId: chat.id, messageId: errEv.messageId });
    assert.equal(explained.events.at(-1)!.type, "done");
    const saved = (await getChat(app, bio, chat.id)).data;
    assert.equal(saved.messages.find((m: any) => m.id === errEv.messageId).simpler, tokensOf(explained.events));

    const emptyAsk = await ask(app, bio, chat.id, "photosynthesis scenario:empty");
    const emptyErr = emptyAsk.events.at(-1)!;
    assert.equal(emptyErr.type, "error");
    assert.equal(emptyErr.messageId, undefined, "unsaved empty answer must not emit messageId");
  });

  test("regression: saveSimpler failure (file corrupted mid-stream) emits an SSE error event", async () => {
    const chat = await newChat(app, bio);
    const asked = await ask(app, bio, chat.id, "photosynthesis");
    const msgId = asked.events.at(-1)!.messageId as string;
    const chatFile = path.join(app.dataDir, "courses", bio, "chats", `${chat.id}.json`);
    const c = JSON.parse(await fs.readFile(chatFile, "utf8"));
    c.messages[1].content = "Answer scenario:slow-finite";
    await fs.writeFile(chatFile, JSON.stringify(c));

    const explainPromise = explainSse({ chatId: chat.id, messageId: msgId });
    await sleep(80);
    await fs.writeFile(chatFile, "{corrupt json");
    const res = await explainPromise;
    assert.equal(res.events.at(-1)!.type, "error", `expected SSE error event, got ${JSON.stringify(res.events)}`);
    assert.ok(await stillAlive(app));
  });
});
