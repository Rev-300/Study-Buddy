// Notes tab: upload zone + list of the course's notes (name, type, text size, date) with remove.
import { useCallback, useEffect, useState } from "react";
import { deleteNote, listNotes } from "../api";
import type { NoteMeta } from "../types";
import ConfirmDialog from "./ConfirmDialog";
import UploadZone from "./UploadZone";

const TYPE_LABEL: Record<NoteMeta["fileType"], string> = { pdf: "PDF", docx: "Word", pptx: "Slides", txt: "Text", md: "Markdown" };

function formatChars(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M characters`;
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k characters` : `${n} characters`;
}

export default function NotesPanel({ courseId }: { courseId: string }) {
  const [notes, setNotes] = useState<NoteMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toRemove, setToRemove] = useState<NoteMeta | null>(null);
  const [removing, setRemoving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setNotes(await listNotes(courseId));
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => void load(), [load]);

  async function confirmRemove() {
    if (!toRemove) return;
    setRemoving(true);
    try {
      await deleteNote(courseId, toRemove.id);
      setNotes((list) => list.filter((n) => n.id !== toRemove.id));
      setToRemove(null);
    } catch (err) {
      const msg = (err as Error).message;
      if (/not found/i.test(msg)) setNotes((list) => list.filter((n) => n.id !== toRemove.id));
      else setError(msg);
      setToRemove(null);
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-6">
      <UploadZone courseId={courseId} onUploaded={(n) => setNotes((list) => [n, ...list])} />

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">
          <span>{error}</span>
          <button onClick={load} className="ml-3 shrink-0 underline">Retry</button>
        </div>
      )}

      <section>
        <h2 className="mb-2 text-sm font-medium text-neutral-400">
          {loading ? "Loading notes…" : `${notes.length} ${notes.length === 1 ? "note" : "notes"}`}
        </h2>
        {!loading && notes.length === 0 && !error && (
          <p className="rounded-xl border border-line px-4 py-6 text-center text-sm text-neutral-500">
            No notes yet. Upload your lecture slides or notes so Study Buddy can answer from them.
          </p>
        )}
        {notes.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {notes.map((n) => (
            <li key={n.id} className="flex items-center gap-3 px-4 py-3 hover:bg-raised/50">
              <span className="w-16 shrink-0 rounded bg-raised px-2 py-0.5 text-center text-xs text-neutral-300">{TYPE_LABEL[n.fileType]}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm" title={n.fileName}>{n.fileName}</p>
                <p className="text-xs text-neutral-500">
                  {formatChars(n.charCount)} · added {new Date(n.uploadedAt).toLocaleDateString()}
                </p>
              </div>
              <button
                onClick={() => setToRemove(n)}
                className="rounded-md px-2 py-1 text-xs text-neutral-400 hover:bg-line hover:text-red-400"
                aria-label={`Remove ${n.fileName}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
        )}
      </section>

      {toRemove && (
        <ConfirmDialog
          title="Remove note?"
          message={`Remove '${toRemove.fileName}'? Study Buddy will stop using it for answers and quizzes.`}
          confirmLabel="Remove"
          busy={removing}
          onConfirm={confirmRemove}
          onCancel={() => !removing && setToRemove(null)}
        />
      )}
    </div>
  );
}
