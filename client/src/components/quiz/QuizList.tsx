// Quiz tab home: saved quizzes (name, date, score) + "New quiz" (DECISIONS #70).
import { useCallback, useEffect, useState } from "react";
import { deleteQuiz, listQuizzes, renameQuiz } from "../../api";
import { Link, navigate } from "../../router";
import type { QuizMeta } from "../../types";
import ConfirmDialog from "../ConfirmDialog";
import QuizSetup from "./QuizSetup";

function status(q: QuizMeta): string {
  if (q.status === "generating") return `Writing… ${q.progress.done}/${q.progress.total}`;
  if (q.status === "failed") return "Couldn't be written";
  if (q.status === "ready") return `${q.questionCount} question${q.questionCount === 1 ? "" : "s"} · not submitted`;
  return `${q.score!.points}/${q.score!.total} · ${q.score!.percent}%`;
}

export default function QuizList({ courseId }: { courseId: string }) {
  const [quizzes, setQuizzes] = useState<QuizMeta[] | null>(null);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [toDelete, setToDelete] = useState<QuizMeta | null>(null);

  const load = useCallback(() => {
    listQuizzes(courseId).then(setQuizzes).catch((e) => setError((e as Error).message));
  }, [courseId]);
  useEffect(load, [load]);
  const writing = quizzes?.some((q) => q.status === "generating");
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [writing, load]);

  async function saveName(q: QuizMeta) {
    const name = draft.trim();
    setEditing(null);
    if (!name || name === q.name) return;
    try {
      const meta = await renameQuiz(courseId, q.id, name);
      setQuizzes((l) => l?.map((x) => (x.id === q.id ? meta : x)) ?? l);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function confirmDelete() {
    if (!toDelete) return;
    try {
      await deleteQuiz(courseId, toDelete.id);
      setQuizzes((l) => l?.filter((x) => x.id !== toDelete.id) ?? l);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setToDelete(null);
    }
  }

  if (creating) {
    return <QuizSetup courseId={courseId} onCancel={() => setCreating(false)} onCreated={(q) => navigate(`/course/${courseId}/quiz/${q.id}`)} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-medium text-neutral-400">{quizzes ? `${quizzes.length} saved quiz${quizzes.length === 1 ? "" : "zes"}` : "Loading…"}</h2>
        <button onClick={() => setCreating(true)} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover">New quiz</button>
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {quizzes?.length === 0 && (
        <p className="rounded-xl border border-line px-4 py-8 text-center text-sm text-neutral-500">No quizzes yet. Make one to test yourself on this course's notes.</p>
      )}
      {!!quizzes?.length && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {quizzes.map((q) => (
            <li key={q.id} className="flex items-center gap-3 px-4 py-3 hover:bg-raised/50">
              <div className="min-w-0 flex-1">
                {editing === q.id ? (
                  <input
                    autoFocus
                    value={draft}
                    maxLength={60}
                    aria-label="Quiz name"
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={() => saveName(q)}
                    onKeyDown={(e) => (e.key === "Enter" ? saveName(q) : e.key === "Escape" && setEditing(null))}
                    className="w-full rounded-lg border border-accent bg-raised px-2 py-1 text-sm outline-none"
                  />
                ) : (
                  <Link to={`/course/${courseId}/quiz/${q.id}`} className="block truncate text-sm hover:underline">{q.name}</Link>
                )}
                <p className="text-xs text-neutral-500">{new Date(q.createdAt).toLocaleDateString()} · {status(q)}</p>
              </div>
              <button onClick={() => { setEditing(q.id); setDraft(q.name); }} className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-line hover:text-neutral-100" aria-label={`Rename ${q.name}`}>Rename</button>
              <button onClick={() => setToDelete(q)} className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-line hover:text-red-400" aria-label={`Delete ${q.name}`}>Delete</button>
            </li>
          ))}
        </ul>
      )}
      {toDelete && (
        <ConfirmDialog title="Delete quiz?" message={`Delete '${toDelete.name}'? Its questions and your answers will be gone for good.`} onConfirm={confirmDelete} onCancel={() => setToDelete(null)} />
      )}
    </div>
  );
}
