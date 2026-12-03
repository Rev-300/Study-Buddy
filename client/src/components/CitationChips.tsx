// Source chips under an answer. Clicking one shows the exact note excerpt (DECISIONS #49, #50).
import { useEffect, useRef, useState } from "react";
import { citeTag, getExcerpt, type Excerpt } from "../api";
import type { Source } from "../types";

type Props = { courseId: string; sources: Source[]; answer: string; open?: string | null; onOpenChange?: (tag: string | null) => void };

// The popover is up to ~320px tall; with less room than this above the chip, it opens below.
const POPOVER_ROOM = 340;

export default function CitationChips({ courseId, sources, answer, open: openProp, onOpenChange }: Props) {
  const [openState, setOpenState] = useState<string | null>(null);
  const open = openProp !== undefined ? openProp : openState;
  const setOpen = (tag: string | null) => (onOpenChange ? onOpenChange(tag) : setOpenState(tag));
  const [below, setBelow] = useState(false);
  // One chip per citation tag (several chunks can share a page); prefer the tags the answer actually cites.
  const all = [...new Map(sources.map((s) => [citeTag(s.fileName, s.location), s])).entries()];
  const cited = all.filter(([tag]) => answer.includes(tag));
  const unique = cited.length ? cited : all;
  if (!unique.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {unique.map(([tag, s]) => (
        <div key={tag} className="relative">
          <button
            onClick={(e) => {
              // Near the top of the chat there is no room above the chip: open the excerpt below it.
              const chip = e.currentTarget.getBoundingClientRect();
              const area = e.currentTarget.closest(".overflow-y-auto")?.getBoundingClientRect();
              setBelow(chip.top - (area?.top ?? 0) < POPOVER_ROOM);
              setOpen(open === tag ? null : tag);
            }}
            aria-expanded={open === tag}
            className={`rounded-full border px-2.5 py-0.5 text-xs ${
              open === tag ? "border-accent text-accent" : "border-line text-neutral-400 hover:border-neutral-500 hover:text-neutral-200"
            }`}
          >
            {tag.slice(1, -1)}
          </button>
          {open === tag && <ExcerptPopover courseId={courseId} source={s} tag={tag} below={below} onClose={() => setOpen(null)} />}
        </div>
      ))}
    </div>
  );
}

type PopoverProps = { courseId: string; source: Source; tag: string; below: boolean; onClose: () => void };

function ExcerptPopover({ courseId, source, tag, below, onClose }: PopoverProps) {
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
      className={`absolute left-0 z-20 w-[min(28rem,80vw)] rounded-xl border border-line bg-panel p-4 text-sm shadow-2xl ${
        below ? "top-full mt-2" : "bottom-full mb-2"
      }`}
    >
      <p className="mb-2 text-xs font-medium text-accent">{tag}</p>
      {!excerpt && !error && <p className="text-neutral-500">Loading excerpt…</p>}
      {error && <p className="text-red-400">{error}</p>}
      {excerpt && <p className="max-h-64 overflow-y-auto whitespace-pre-wrap leading-relaxed text-neutral-300">{excerpt.text}</p>}
    </div>
  );
}
