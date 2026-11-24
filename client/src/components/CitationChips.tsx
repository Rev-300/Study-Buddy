// Source chips under an answer. Clicking one shows the exact note excerpt (DECISIONS #49, #50).
import { useEffect, useRef, useState } from "react";
import { citeTag, getExcerpt, type Excerpt } from "../api";
import type { Source } from "../types";

export default function CitationChips({ courseId, sources }: { courseId: string; sources: Source[] }) {
  const [open, setOpen] = useState<string | null>(null);
  // One chip per citation tag (several chunks can share a page).
  const unique = [...new Map(sources.map((s) => [citeTag(s.fileName, s.location), s])).entries()];
  if (!unique.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {unique.map(([tag, s]) => (
        <div key={tag} className="relative">
          <button
            onClick={() => setOpen(open === tag ? null : tag)}
            aria-expanded={open === tag}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${
              open === tag ? "border-accent text-accent" : "border-line text-neutral-400 hover:border-neutral-500 hover:text-neutral-200"
            }`}
          >
            {tag.slice(1, -1)}
          </button>
          {open === tag && <ExcerptPopover courseId={courseId} source={s} tag={tag} onClose={() => setOpen(null)} />}
        </div>
      ))}
    </div>
  );
}

function ExcerptPopover({ courseId, source, tag, onClose }: { courseId: string; source: Source; tag: string; onClose: () => void }) {
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null);
  const [error, setError] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    getExcerpt(courseId, source.chunkId)
      .then((e) => live && setExcerpt(e))
      .catch((err) => live && setError((err as Error).message));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onClick = (e: MouseEvent) => ref.current && !ref.current.parentElement?.contains(e.target as Node) && onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      live = false;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [courseId, source.chunkId, onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label={`Excerpt from ${tag}`}
      className="absolute bottom-full left-0 z-20 mb-2 w-[min(28rem,80vw)] rounded-xl border border-line bg-panel p-4 text-sm shadow-2xl"
    >
      <p className="mb-2 text-xs font-medium text-accent">{tag}</p>
      {!excerpt && !error && <p className="text-neutral-500">Loading excerpt…</p>}
      {error && <p className="text-red-400">{error}</p>}
      {excerpt && <p className="max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed text-neutral-300">{excerpt.text}</p>}
    </div>
  );
}
