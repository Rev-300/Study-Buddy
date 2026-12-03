// Home: a welcoming start screen with the owl, a quick "new course", course cards and what you can do.
import { FileUp, Lightbulb, ListChecks, Lock, MessageSquareQuote, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { getHealth, listChats, listNotes, listQuizzes } from "../api";
import { OwlMark } from "../components/Logo";
import { Link } from "../router";
import type { Course } from "../types";

type Stats = { notes: number; chats: number; quizzes: number };

const FEATURES = [
  { icon: FileUp, title: "Upload notes", text: "PDF, slides, Word or Markdown" },
  { icon: MessageSquareQuote, title: "Ask with citations", text: "Every answer shows its page" },
  { icon: ListChecks, title: "Quiz yourself", text: "Multiple choice and short answer" },
  { icon: Lightbulb, title: "Explain simpler", text: "An analogy and an example" },
];

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export default function HomePage({ courses, onCreate }: { courses: Course[]; onCreate: (name: string) => Promise<void> }) {
  const [model, setModel] = useState("");
  const [stats, setStats] = useState<Record<string, Stats>>({});
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getHealth().then((h) => setModel(h.model)).catch(() => setModel(""));
  }, []);

  useEffect(() => {
    let live = true;
    for (const c of courses) {
      Promise.all([listNotes(c.id), listChats(c.id), listQuizzes(c.id)])
        .then(([n, ch, q]) => live && setStats((s) => ({ ...s, [c.id]: { notes: n.length, chats: ch.length, quizzes: q.length } })))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [courses]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(name);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="relative h-full overflow-y-auto">
      {/* soft amber glow behind the hero */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[480px]"
        style={{ background: "radial-gradient(ellipse 60% 70% at 50% 0%, rgba(242,184,75,0.16), transparent 70%)" }}
        aria-hidden
      />
      <div className="relative mx-auto max-w-5xl px-8 py-14">
        <section className="flex flex-col items-center text-center">
          <OwlMark size={104} />
          <h1 className="mt-6 font-display text-5xl font-semibold tracking-tight">What are we studying today?</h1>
          <p className="mt-3 max-w-xl text-lg text-neutral-400">
            Your notes, your questions, your computer. Ask, quiz yourself and get things explained, with every answer traced back to your notes.
          </p>
          <form onSubmit={create} className="mt-8 flex w-full max-w-md gap-2">
            <input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder="New course name, e.g. Biology 101"
              aria-label="New course name"
              className="flex-1 rounded-xl border border-line bg-raised px-4 py-3 outline-none placeholder:text-neutral-500 focus:border-accent"
            />
            <button
              type="submit"
              disabled={!name.trim() || busy}
              className="flex items-center gap-2 rounded-xl bg-accent px-5 py-3 font-medium text-surface hover:bg-accent-hover disabled:opacity-40"
            >
              <Plus className="h-4 w-4" aria-hidden /> Create
            </button>
          </form>
          {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
          <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-surface/70 px-4 py-1.5 text-sm text-neutral-300">
            <Lock className="h-3.5 w-3.5 text-accent" aria-hidden /> Runs on this PC{model && <> · <span className="text-neutral-400">{model}</span></>}
          </p>
        </section>

        {courses.length > 0 && (
          <section className="mt-14">
            <h2 className="mb-4 text-sm font-medium uppercase tracking-wide text-neutral-500">Your courses</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {courses.map((c) => {
                const s = stats[c.id];
                return (
                  <div key={c.id} className="group rounded-2xl border border-line bg-raised/60 p-5 transition-colors hover:border-accent/60">
                    <Link to={`/course/${c.id}`} className="block">
                      <h3 className="truncate font-display text-2xl font-semibold group-hover:text-accent" title={c.name}>{c.name}</h3>
                      <p className="mt-1 text-sm text-neutral-400">
                        {s ? `${plural(s.notes, "note")} · ${plural(s.chats, "chat")} · ${plural(s.quizzes, "quiz", "quizzes")}` : "…"}
                      </p>
                    </Link>
                    <div className="mt-4 flex gap-2 text-sm">
                      <Link to={`/course/${c.id}`} className="rounded-lg bg-surface px-3 py-1.5 text-neutral-300 hover:text-ink">Chat</Link>
                      <Link to={`/course/${c.id}/notes`} className="rounded-lg bg-surface px-3 py-1.5 text-neutral-300 hover:text-ink">Notes</Link>
                      <Link to={`/course/${c.id}/quiz`} className="rounded-lg bg-surface px-3 py-1.5 text-neutral-300 hover:text-ink">Quiz</Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="mt-14">
          <h2 className="mb-4 text-sm font-medium uppercase tracking-wide text-neutral-500">What you can do</h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <div key={title} className="rounded-2xl border border-line bg-surface/60 p-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/15">
                  <Icon className="h-5 w-5 text-accent" aria-hidden />
                </span>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1 text-sm text-neutral-400">{text}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
