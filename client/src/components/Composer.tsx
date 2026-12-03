// The question box: Enter sends, Shift+Enter adds a line, Stop while an answer streams.
import { useEffect, useRef, useState, type FormEvent } from "react";

const MAX = 4000;

export default function Composer({ busy, onSend, onStop }: { busy: boolean; onSend: (q: string) => void; onStop: () => void }) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the text, up to about 8 lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    if (!text) return; // empty: one row (a size measured in a narrow window must not stick)
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const q = text.trim();
    if (!q || busy) return;
    onSend(q);
    setText("");
  }

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-3xl px-6 pb-6">
      <div className="flex items-end gap-2 rounded-2xl border border-line bg-raised p-2 focus-within:border-neutral-500">
        <textarea
          ref={ref}
          rows={1}
          value={text}
          maxLength={MAX}
          autoFocus
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder="Ask a question about your notes…"
          aria-label="Your question"
          className="max-h-[200px] flex-1 resize-none bg-transparent px-3 py-2 outline-none placeholder:text-neutral-500"
        />
        {busy ? (
          <button type="button" onClick={onStop} className="rounded-xl bg-neutral-600 px-4 py-2 text-sm font-medium hover:bg-neutral-500">
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!text.trim()} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-surface hover:bg-accent-hover disabled:opacity-40">
            Send
          </button>
        )}
      </div>
      <p className="mt-2 text-center text-xs text-neutral-500">Study Buddy answers only from this course's notes, running on a local model.</p>
    </form>
  );
}
