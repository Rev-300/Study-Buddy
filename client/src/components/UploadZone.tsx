// Drop zone + "Upload notes" button. Shows each file's progress or error.
import { useRef, useState, type DragEvent } from "react";
import { ACCEPTED_TYPES, MAX_UPLOAD_MB, uploadNote } from "../api";
import type { NoteMeta } from "../types";
import { Upload } from "lucide-react";

type Item = { key: string; name: string; progress: number; error?: string };

export default function UploadZone({ courseId, onUploaded }: { courseId: string; onUploaded: (n: NoteMeta) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const busy = items.some((i) => !i.error && i.progress < 1);

  const update = (key: string, patch: Partial<Item>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  async function uploadAll(files: File[]) {
    const queued = files.map((f) => ({ file: f, key: `${f.name}-${Date.now()}-${Math.random()}` }));
    setItems((list) => [...list, ...queued.map((q) => ({ key: q.key, name: q.file.name, progress: 0 }))]);
    // One at a time: keeps the server and the progress bars easy to follow.
    for (const { file, key } of queued) {
      const ext = "." + (file.name.split(".").pop() ?? "").toLowerCase();
      if (!ACCEPTED_TYPES.includes(ext) && ext !== ".markdown") {
        update(key, { error: `Unsupported file type. Upload one of: ${ACCEPTED_TYPES.join(", ")}.` });
        continue;
      }
      if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
        update(key, { error: `File is too large (max ${MAX_UPLOAD_MB} MB).` });
        continue;
      }
      try {
        const note = await uploadNote(courseId, file, (p) => update(key, { progress: Math.min(p, 0.99) }));
        update(key, { progress: 1 });
        onUploaded(note);
        setItems((list) => list.filter((i) => i.key !== key));
      } catch (err) {
        update(key, { error: (err as Error).message });
      }
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (files.length) void uploadAll(files);
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
          dragging ? "border-accent bg-accent/10" : "border-line"
        }`}
      >
        <p className="text-neutral-300">Drag files here, or</p>
        <button
          onClick={() => inputRef.current?.click()}
          className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover"
        >
          <span className="flex items-center gap-2"><Upload className="h-4 w-4" aria-hidden /> Upload notes</span>
        </button>
        <p className="mt-3 text-xs text-neutral-500">
          PDF, Word (.docx), PowerPoint (.pptx), TXT or Markdown · up to {MAX_UPLOAD_MB} MB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={[...ACCEPTED_TYPES, ".markdown"].join(",")}
          className="hidden"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = ""; // allow picking the same file again
            if (files.length) void uploadAll(files);
          }}
        />
      </div>

      {items.length > 0 && (
        <ul className="mt-3 space-y-2" aria-live="polite">
          {items.map((i) => (
            <li key={i.key} className="rounded-lg bg-raised px-3 py-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="truncate">{i.name}</span>
                {i.error ? (
                  <button onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))} className="text-xs text-neutral-400 hover:text-neutral-100">
                    Dismiss
                  </button>
                ) : (
                  <span className="shrink-0 text-xs text-neutral-400">{i.progress >= 0.99 ? "Reading file…" : `${Math.round(i.progress * 100)}%`}</span>
                )}
              </div>
              {i.error ? (
                <p className="mt-1 text-xs text-red-400">{i.error}</p>
              ) : (
                <div className="mt-2 h-1 overflow-hidden rounded bg-line">
                  <div className="h-full bg-accent transition-all" style={{ width: `${Math.max(i.progress, 0.03) * 100}%` }} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {busy && <p className="sr-only">Uploading…</p>}
    </div>
  );
}
