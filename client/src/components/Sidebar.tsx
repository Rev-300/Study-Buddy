// Left sidebar: app title, course list, new course, model test link.
import { Fragment, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "../router";
import type { Course } from "../types";
import CourseItem from "./CourseItem";
import { FlaskConical, Plus } from "lucide-react";
import { Wordmark } from "./Logo";

type Props = {
  courses: Course[];
  loading: boolean;
  activeId?: string;
  onCreate: (name: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (course: Course) => void;
  underActive?: ReactNode; // shown below the open course (its chats)
};

export default function Sidebar({ courses, loading, activeId, onCreate, onRename, onDelete, underActive }: Props) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onCreate(name);
      setName("");
      setAdding(false);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function closeForm() {
    setAdding(false);
    setName("");
    setError("");
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-line bg-surface">
      <Link to="/" className="px-4 py-5" aria-label="Study Buddy home">
        <Wordmark size={22} />
      </Link>

      <div className="px-2">
        {adding ? (
          <form onSubmit={submit}>
            <input
              autoFocus
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && closeForm()}
              onBlur={() => !name.trim() && closeForm()}
              placeholder="Course name, e.g. Math"
              aria-label="New course name"
              className="w-full rounded-lg border border-accent bg-raised px-3 py-2 text-sm outline-none placeholder:text-neutral-500"
            />
            {error && <p className="px-1 pt-1 text-xs text-red-400">{error}</p>}
          </form>
        ) : (
          <button
            onClick={() => setAdding(true)}
            className="flex w-full items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:bg-raised"
          >
            <Plus className="h-4 w-4 text-accent" aria-hidden /> New course
          </button>
        )}
      </div>

      <p className="px-5 pb-1 pt-5 text-xs font-medium uppercase tracking-wide text-neutral-500">Courses</p>
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2" aria-label="Courses">
        {loading && <p className="px-3 py-2 text-sm text-neutral-500">Loading…</p>}
        {!loading && courses.length === 0 && <p className="px-3 py-2 text-sm text-neutral-500">No courses yet.</p>}
        {courses.map((c) => (
          <Fragment key={c.id}>
            <CourseItem
              course={c}
              active={c.id === activeId}
              onRename={(n) => onRename(c.id, n)}
              onDelete={() => onDelete(c)}
            />
            {c.id === activeId && underActive}
          </Fragment>
        ))}
      </nav>

      <Link to="/test" className="m-2 rounded-lg px-3 py-2 text-sm text-neutral-500 hover:bg-raised hover:text-neutral-100">
        <span className="flex items-center gap-2"><FlaskConical className="h-4 w-4" aria-hidden /> Model test</span>
      </Link>
    </aside>
  );
}
