// "New quiz" form: how many of each question type, and which notes (DECISIONS #67, #68).
import { useEffect, useState, type FormEvent } from "react";
import { createQuiz, listNotes, MAX_QUESTIONS } from "../../api";
import type { NoteMeta, QuizMeta } from "../../types";

type Props = { courseId: string; onCreated: (q: QuizMeta) => void; onCancel: () => void };

export default function QuizSetup({ courseId, onCreated, onCancel }: Props) {
  const [notes, setNotes] = useState<NoteMeta[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [mc, setMc] = useState(5);
  const [short, setShort] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listNotes(courseId)
      .then((n) => {
        setNotes(n);
        setPicked(new Set(n.map((x) => x.id)));
      })
      .catch((e) => setError((e as Error).message));
  }, [courseId]);

  const total = mc + short;
  const problem =
    total < 1 ? "Choose at least 1 question." : total > MAX_QUESTIONS ? `A quiz can have up to ${MAX_QUESTIONS} questions.` : picked.size === 0 ? "Pick at least one note." : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (problem || busy) return;
    setBusy(true);
    try {
      onCreated(await createQuiz(courseId, mc, short, [...picked]));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (notes && notes.length === 0) {
    return <p className="rounded-xl border border-line p-6 text-center text-neutral-400">This course has no notes yet. Upload notes first, then make a quiz.</p>;
  }

  return (
    <form onSubmit={submit} className="space-y-6 rounded-2xl border border-line p-6">
      <h2 className="text-lg font-semibold">New quiz</h2>
      <div className="flex flex-wrap gap-6">
        <NumberField label="Multiple choice" value={mc} onChange={setMc} />
        <NumberField label="Short answer" value={short} onChange={setShort} />
        <p className="self-end pb-2 text-sm text-neutral-400">{total} question{total === 1 ? "" : "s"} · up to {MAX_QUESTIONS}</p>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm text-neutral-400">Notes to be quizzed on</legend>
        {!notes && <p className="text-sm text-neutral-500">Loading notes…</p>}
        <div className="max-h-56 space-y-1 overflow-y-auto">
          {notes?.map((n) => (
            <label key={n.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-raised">
              <input type="checkbox" checked={picked.has(n.id)} onChange={() => toggle(n.id)} className="accent-[#f2b84b]" />
              <span className="truncate text-sm">{n.fileName}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {total > 10 && total <= MAX_QUESTIONS && <p className="text-sm text-neutral-400">Writing {total} questions takes a few minutes on the local model.</p>}
      {(error || problem) && <p className="text-sm text-red-400">{error || problem}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="rounded-lg px-4 py-2 text-sm hover:bg-raised">Cancel</button>
        <button type="submit" disabled={!!problem || busy || !notes} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover disabled:opacity-40">
          {busy ? "Starting…" : "Make quiz"}
        </button>
      </div>
    </form>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="text-sm">
      <span className="mb-1 block text-neutral-400">{label}</span>
      <input
        type="number"
        min={0}
        max={MAX_QUESTIONS}
        value={value}
        onChange={(e) => onChange(Math.max(0, Math.min(MAX_QUESTIONS, Math.floor(Number(e.target.value) || 0))))}
        className="w-24 rounded-lg border border-line bg-raised px-3 py-2 outline-none focus:border-accent"
      />
    </label>
  );
}
