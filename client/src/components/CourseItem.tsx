// One course row in the sidebar: open, rename inline, delete.
import { useState, type FormEvent } from "react";
import { Link } from "../router";
import type { Course } from "../types";

type Props = {
  course: Course;
  active: boolean;
  onRename: (name: string) => Promise<void>;
  onDelete: () => void;
};

export default function CourseItem({ course, active, onRename, onDelete }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(course.name);
  const [error, setError] = useState("");

  async function save(e?: FormEvent) {
    e?.preventDefault();
    const name = draft.trim();
    if (!name || name === course.name) return cancel();
    try {
      await onRename(name);
      setEditing(false);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function cancel() {
    setDraft(course.name);
    setEditing(false);
    setError("");
  }

  if (editing) {
    return (
      <form onSubmit={save} className="px-1 py-0.5">
        <input
          autoFocus
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => save()}
          onKeyDown={(e) => e.key === "Escape" && cancel()}
          aria-label="Course name"
          className="w-full rounded-lg border border-accent bg-raised px-2 py-1.5 text-sm outline-none"
        />
        {error && <p className="px-1 pt-1 text-xs text-red-400">{error}</p>}
      </form>
    );
  }

  return (
    <div
      className={`group flex items-center rounded-lg text-sm ${
        active ? "bg-raised text-neutral-100" : "text-neutral-300 hover:bg-raised/60"
      }`}
    >
      <Link to={`/course/${course.id}`} className="min-w-0 flex-1 truncate px-3 py-2" title={course.name}>
        {course.name}
      </Link>
      <div className={`flex shrink-0 pr-1 ${active ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}>
        <IconButton label={`Rename ${course.name}`} onClick={() => setEditing(true)}>
          <path d="M4 20h4L19 9l-4-4L4 16v4z M14 6l4 4" />
        </IconButton>
        <IconButton label={`Delete ${course.name}`} onClick={onDelete} danger>
          <path d="M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13" />
        </IconButton>
      </div>
    </div>
  );
}

function IconButton(props: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      title={props.label}
      aria-label={props.label}
      className={`rounded-md p-1.5 text-neutral-400 hover:bg-line ${props.danger ? "hover:text-red-400" : "hover:text-neutral-100"}`}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {props.children}
      </svg>
    </button>
  );
}
