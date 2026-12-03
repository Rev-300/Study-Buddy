// One chat message: the user's question (right) or Study Buddy's answer (left, Markdown + citations).
import { useState } from "react";
import AnswerMarkdown from "./AnswerMarkdown";
import { isNotCovered } from "../api";
import type { Message } from "../types";
import CitationChips from "./CitationChips";
import SimplerBox from "./SimplerBox";
import { OwlMark } from "./Logo";

type Props = {
  courseId: string;
  message: Message;
  streaming?: boolean;
  error?: string;
  explaining?: boolean;
  explainError?: string;
  onExplain?: () => void;
  onStopExplain?: () => void;
};

export default function MessageBubble({ courseId, message, streaming, error, explaining, explainError, onExplain, onStopExplain }: Props) {
  const [openTag, setOpenTag] = useState<string | null>(null); // the excerpt shown, from a chip or an inline tag
  if (message.role === "user") {
    return <div className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl bg-raised px-4 py-2.5">{message.content}</div>;
  }
  const notCovered = isNotCovered(message.content);
  const canExplain = !streaming && !notCovered && Boolean(message.content.trim()) && Boolean(onExplain);
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface ring-1 ring-line" aria-hidden>
        <OwlMark size={24} />
      </span>
      <div className="min-w-0 flex-1">
        {message.content ? (
          <div className="answer leading-relaxed">
            <AnswerMarkdown onCite={!streaming && !notCovered && message.sources?.length ? setOpenTag : undefined}>{message.content}</AnswerMarkdown>
            {streaming && <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-accent align-middle" />}
          </div>
        ) : (
          streaming && <p className="text-sm text-neutral-400">Searching your notes and thinking…</p>
        )}
        {error && <p className="mt-2 rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300">{error}</p>}
        {!streaming && !notCovered && <CitationChips courseId={courseId} sources={message.sources ?? []} answer={message.content} open={openTag} onOpenChange={setOpenTag} />}
        {canExplain && (
          <SimplerBox
            simpler={message.simpler}
            streaming={explaining}
            error={explainError}
            onExplain={onExplain!}
            onStop={onStopExplain}
          />
        )}
      </div>
    </div>
  );
}
