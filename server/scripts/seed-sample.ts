// Seeds the demo "AI Lab" course from server/data/sample/ through the running app's API (DECISIONS #79–82).
// Run from the repo root with the app running:  npm run seed   (optional: npm run seed -- "your question")
// Safe to run again: the course is created once, files already in it are skipped, an unanswered
// example chat is replaced (not piled up), and a quiz is only written when no usable one exists.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { cleanFileName } from "../src/filenames.js";
import { isNotCovered } from "../src/prompts.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
// .env wins over the shell (like the server), except when tests point the seed elsewhere with SEED_API.
const fileEnv = fs.existsSync(path.join(ROOT, ".env")) ? dotenv.parse(fs.readFileSync(path.join(ROOT, ".env"))) : {};
const env = (k: string) => (process.env.SEED_API ? process.env[k] ?? fileEnv[k] : fileEnv[k] ?? process.env[k]);
// SEED_API / SEED_SAMPLE_DIR exist only so tests can point the seed at a test server and a temp folder.
const API = process.env.SEED_API || `http://localhost:${env("PORT") ?? 4000}/api`;
const MODEL_URL = (env("QWEN_BASE_URL") ?? "").replace(/\/+$/, "");
const SAMPLE = process.env.SEED_SAMPLE_DIR ? path.resolve(process.env.SEED_SAMPLE_DIR) : path.join(ROOT, "server", "data", "sample");
const COURSE = "AI Lab";
const TYPES = [".pdf", ".pptx", ".docx", ".txt", ".md", ".markdown"];
const QUESTION_ARG = process.argv.slice(2).join(" ").trim();
const EXAMPLE_TITLE = "Example: ";

type Course = { id: string; name: string };
type Msg = { role: string; content: string };

async function api<T>(p: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + p, {
    ...init,
    headers: init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${init.method ?? "GET"} ${p} → ${res.status}`);
  return data;
}

/** One seed at a time per app: a second run waits, so two runs can't create two "AI Lab" courses. */
async function withSeedLock<T>(task: () => Promise<T>): Promise<T> {
  const lock = path.join(os.tmpdir(), `study-buddy-seed-${crypto.createHash("sha1").update(API).digest("hex").slice(0, 12)}.lock`);
  for (let waited = 0; ; waited += 500) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: "wx" });
      break;
    } catch {
      if (lockIsStale(lock)) {
        fs.rmSync(lock, { force: true }); // left behind by a run that was stopped: take over silently
        continue;
      }
      if (waited === 0) console.log("Another seed is running; waiting for it to finish…");
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  const release = () => fs.rmSync(lock, { force: true });
  const onSignal = () => {
    release();
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    return await task();
  } finally {
    release();
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

/** A lock is stale if the run that made it has ended (or it's older than 15 minutes). */
function lockIsStale(lock: string): boolean {
  try {
    const pid = Number(fs.readFileSync(lock, "utf8"));
    if (Date.now() - fs.statSync(lock).mtimeMs > 15 * 60_000) return true;
    if (!Number.isInteger(pid) || pid <= 0) return false; // being written right now
    process.kill(pid, 0); // throws if that process no longer exists
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ESRCH";
  }
}

async function main() {
  try {
    await api("/health");
  } catch {
    throw new Error(`Can't reach the app at ${API}. Start it first with "npm run dev".`);
  }
  const files = fs.existsSync(SAMPLE)
    ? fs.readdirSync(SAMPLE).filter((f) => {
        const isFile = fs.statSync(path.join(SAMPLE, f), { throwIfNoEntry: false })?.isFile() ?? false;
        return isFile && TYPES.includes(path.extname(f).toLowerCase()) && f.toLowerCase() !== "readme.md";
      })
    : [];
  if (!files.length) throw new Error(`No note files in ${SAMPLE}. Copy your AI Lab PDFs/slides there first.`);

  await withSeedLock(async () => {
    const courses = await api<Course[]>("/courses");
    const course = courses.find((c) => c.name === COURSE) ?? (await api<Course>("/courses", { method: "POST", body: JSON.stringify({ name: COURSE }) }));
    console.log(`Course "${course.name}" (${course.id})`);
    await uploadNew(course.id, files);

    if ((await api<unknown[]>(`/courses/${course.id}/notes`)).length === 0) {
      throw new Error("No notes could be uploaded, so no example chat or quiz was made. Check the files above.");
    }
    if (!(await modelUp())) {
      console.log("  ! Bionic (the model) isn't reachable: skipped the example chat and quiz. Start it and run npm run seed again.");
    } else {
      await exampleChat(course.id);
      await exampleQuiz(course.id);
    }
  });
  console.log("Done. Open http://localhost:5173 and pick the AI Lab course.");
}

async function uploadNew(courseId: string, files: string[]) {
  const have = new Set((await api<{ fileName: string }[]>(`/courses/${courseId}/notes`)).map((n) => n.fileName.toLowerCase()));
  for (const f of files) {
    // Compare the name the server will store (it tidies spaces and odd characters).
    if (have.has(cleanFileName(f).toLowerCase())) {
      console.log(`  = ${f} (already there)`);
      continue;
    }
    try {
      const form = new FormData();
      form.append("file", new Blob([fs.readFileSync(path.join(SAMPLE, f))]), f);
      const note = await api<{ charCount: number }>(`/courses/${courseId}/notes`, { method: "POST", body: form });
      console.log(`  + ${f} (${note.charCount.toLocaleString("en")} characters)`);
    } catch (err) {
      console.log(`  ! ${f}: ${(err as Error).message}`);
    }
  }
}

async function modelUp(): Promise<boolean> {
  try {
    return (await fetch(`${MODEL_URL}/models`, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}

/** A question the notes can answer: about the oldest note's name, unless one was given. */
async function exampleQuestion(courseId: string): Promise<string> {
  if (QUESTION_ARG) return QUESTION_ARG;
  const notes = await api<{ fileName: string }[]>(`/courses/${courseId}/notes`);
  const first = notes[notes.length - 1];
  return `Explain the key ideas in ${first.fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ")}.`;
}

async function exampleChat(courseId: string) {
  const question = await exampleQuestion(courseId);
  for (const c of await api<{ id: string; title: string }[]>(`/courses/${courseId}/chats`)) {
    const msgs = (await api<{ messages: Msg[] }>(`/courses/${courseId}/chats/${c.id}`)).messages;
    if (msgs.some((m) => m.role === "assistant" && !isNotCovered(m.content))) {
      return console.log("  = example chat (course already has an answered chat)");
    }
    // An earlier example chat (the seed's own, by title) that went unanswered: replace it, don't pile up.
    if (c.title.startsWith(EXAMPLE_TITLE)) await api(`/courses/${courseId}/chats/${c.id}`, { method: "DELETE" });
  }
  const title = (EXAMPLE_TITLE + question).slice(0, 80);
  const chat = await api<{ id: string }>(`/courses/${courseId}/chats`, { method: "POST", body: JSON.stringify({ title }) });
  process.stdout.write(`  + example chat: asking "${question}"… `);
  const res = await fetch(`${API}/courses/${courseId}/chats/${chat.id}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: question }),
  });
  const events = (await res.text())
    .split("\n")
    .filter((l) => l.startsWith("data:"))
    .map((l) => JSON.parse(l.slice(5)) as { type: string; text?: string; error?: string });
  const answer = events.filter((e) => e.type === "token").map((e) => e.text).join("");
  const end = events[events.length - 1];
  if (end?.type !== "done") return console.log(`no answer (${end?.error ?? res.status})`);
  console.log(isNotCovered(answer) ? 'answered, but the notes didn\'t cover it: try npm run seed -- "<a question about your notes>"' : "answered");
}

async function exampleQuiz(courseId: string) {
  const quizzes = await api<{ status: string }[]>(`/courses/${courseId}/quizzes`);
  if (quizzes.some((q) => q.status !== "failed")) return console.log("  = example quiz (course already has a quiz)");
  const quiz = await api<{ id: string }>(`/courses/${courseId}/quizzes`, { method: "POST", body: JSON.stringify({ mc: 5, short: 0 }) });
  process.stdout.write("  + example quiz: writing 5 questions (1–3 minutes)… ");
  for (;;) {
    await new Promise((r) => setTimeout(r, 3000));
    const q = await api<{ status: string; error?: string; questions: unknown[] }>(`/courses/${courseId}/quizzes/${quiz.id}`);
    if (q.status === "generating") continue;
    return console.log(q.status === "ready" ? `ready (${q.questions.length} questions, not taken yet)` : `failed: ${q.error}`);
  }
}

main().catch((err) => {
  console.error(`Seed failed: ${(err as Error).message}`);
  process.exit(1);
});
