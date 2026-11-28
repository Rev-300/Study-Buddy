// Seeds the demo "AI Lab" course from server/data/sample/ through the running app's API (DECISIONS #79–82).
// Run from the repo root with the app running:  npm run seed
// Safe to run again: the course is created once, files already in it are skipped,
// and the example chat/quiz are only made when the course has none.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
dotenv.config({ path: path.join(ROOT, ".env"), quiet: true });
const API = `http://localhost:${process.env.PORT ?? 4000}/api`;
const SAMPLE = path.join(ROOT, "server", "data", "sample");
const COURSE = "AI Lab";
const TYPES = [".pdf", ".pptx", ".docx", ".txt", ".md", ".markdown"];
// Optional: npm run seed -- "What is backpropagation?"  (otherwise built from the first note's first line)
const QUESTION_ARG = process.argv.slice(2).join(" ").trim();

type Course = { id: string; name: string };

async function api<T>(p: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + p, {
    ...init,
    headers: init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `${init.method ?? "GET"} ${p} → ${res.status}`);
  return data;
}

async function main() {
  try {
    await api("/health");
  } catch {
    throw new Error(`Can't reach the app at ${API}. Start it first with "npm run dev".`);
  }
  const files = fs.existsSync(SAMPLE)
    ? fs.readdirSync(SAMPLE).filter((f) => TYPES.includes(path.extname(f).toLowerCase()) && f.toLowerCase() !== "readme.md")
    : [];
  if (!files.length) throw new Error(`No note files in ${SAMPLE}. Copy your AI Lab PDFs/slides there first.`);

  const courses = await api<Course[]>("/courses");
  const course = courses.find((c) => c.name === COURSE) ?? (await api<Course>("/courses", { method: "POST", body: JSON.stringify({ name: COURSE }) }));
  console.log(`Course "${course.name}" (${course.id})`);

  const notes = await api<{ fileName: string }[]>(`/courses/${course.id}/notes`);
  const have = new Set(notes.map((n) => n.fileName.toLowerCase()));
  for (const f of files) {
    if (have.has(f.toLowerCase())) {
      console.log(`  = ${f} (already there)`);
      continue;
    }
    const form = new FormData();
    form.append("file", new Blob([fs.readFileSync(path.join(SAMPLE, f))]), f);
    try {
      const note = await api<{ charCount: number }>(`/courses/${course.id}/notes`, { method: "POST", body: form });
      console.log(`  + ${f} (${note.charCount.toLocaleString("en")} characters)`);
    } catch (err) {
      console.log(`  ! ${f}: ${(err as Error).message}`);
    }
  }

  if (!(await modelUp())) {
    console.log("  ! Bionic (the model) isn't reachable: skipped the example chat and quiz. Start it and run npm run seed again.");
  } else {
    await exampleChat(course.id);
    await exampleQuiz(course.id);
  }
  console.log("Done. Open http://localhost:5173 and pick the AI Lab course.");
}

async function modelUp(): Promise<boolean> {
  const base = (process.env.QWEN_BASE_URL ?? "").replace(/\/+$/, "");
  try {
    return (await fetch(`${base}/models`, { signal: AbortSignal.timeout(5000) })).ok;
  } catch {
    return false;
  }
}

/** A question the notes can answer: about the first line of the first note (e.g. a lecture title). */
async function exampleQuestion(courseId: string): Promise<string> {
  if (QUESTION_ARG) return QUESTION_ARG;
  type Note = { id: string; fileName: string };
  const notes = await api<Note[]>(`/courses/${courseId}/notes`);
  const first = notes[notes.length - 1]; // oldest
  const title = first ? first.fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") : "these notes";
  return `Explain the key ideas in ${title}.`;
}

async function exampleChat(courseId: string) {
  type ChatMeta = { id: string };
  type Chat = { messages: { role: string; content: string }[] };
  for (const c of await api<ChatMeta[]>(`/courses/${courseId}/chats`)) {
    const chat = await api<Chat>(`/courses/${courseId}/chats/${c.id}`);
    if (chat.messages.some((m) => m.role === "assistant" && !m.content.includes("don't cover that"))) {
      return console.log("  = example chat (course already has an answered chat)");
    }
  }
  const QUESTION = await exampleQuestion(courseId);
  const chat = await api<{ id: string }>(`/courses/${courseId}/chats`, { method: "POST", body: JSON.stringify({}) });
  process.stdout.write(`  + example chat: asking "${QUESTION}"… `);
  const res = await fetch(`${API}/courses/${courseId}/chats/${chat.id}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: QUESTION }),
  });
  const text = await res.text();
  const last = text.trim().split("\n").filter((l) => l.startsWith("data:")).pop() ?? "";
  const covered = !text.includes("don't cover that") && !text.includes("don\u2019t cover that");
  console.log(!last.includes('"done"') ? `no answer (${last.slice(5, 160) || res.status})` : covered ? "answered" : "answered, but the notes didn't cover it: try npm run seed -- \"<a question about your notes>\"");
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
    console.log(q.status === "ready" ? `ready (${q.questions.length} questions, not taken yet)` : `failed: ${q.error}`);
    return;
  }
}

main().catch((err) => {
  console.error(`Seed failed: ${(err as Error).message}`);
  process.exit(1);
});
