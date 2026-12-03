// Taking a quiz: one question at a time, Back/Next, answers saved as you go, Submit at the end (DECISIONS #73).
import { useEffect, useRef, useState } from "react";
import { saveResponse, submitQuiz } from "../../api";
import type { Quiz, QuizResponse } from "../../types";
import ConfirmDialog from "../ConfirmDialog";

type Props = { courseId: string; quiz: Quiz; onSubmitted: (q: Quiz) => void };

export default function QuizTake({ courseId, quiz, onSubmitted }: Props) {
  const [answers, setAnswers] = useState<Record<string, QuizResponse>>(() => Object.fromEntries(quiz.responses.map((r) => [r.questionId, r])));
  const firstOpen = quiz.questions.findIndex((q) => !answers[q.id]);
  const [index, setIndex] = useState(firstOpen === -1 ? 0 : firstOpen);
  const [saveError, setSaveError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [askSubmit, setAskSubmit] = useState(false);
  const pending = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const q = quiz.questions[index];
  const answered = (id: string) => {
    const a = answers[id];
    return !!a && (a.choiceIndex !== undefined || !!a.text?.trim());
  };
  const unanswered = quiz.questions.filter((x) => !answered(x.id)).length;

  async function persist(r: QuizResponse) {
    try {
      await saveResponse(courseId, quiz.id, r);
      setSaveError("");
    } catch (err) {
      setSaveError(`Couldn't save your answer: ${(err as Error).message}`);
    }
  }

  function choose(choiceIndex: number) {
    const r = { questionId: q.id, choiceIndex };
    setAnswers((a) => ({ ...a, [q.id]: r }));
    void persist(r);
  }

  function type(text: string) {
    const r = { questionId: q.id, text };
    setAnswers((a) => ({ ...a, [q.id]: r }));
    clearTimeout(pending.current[q.id]);
    pending.current[q.id] = setTimeout(() => void persist(r), 600); // save after a short pause in typing
  }

  // Save any typed-but-unsaved answer right away (before moving or submitting).
  async function flush() {
    const waiting = Object.entries(pending.current);
    pending.current = {};
    await Promise.all(waiting.map(([id, t]) => (clearTimeout(t), persist(answers[id]))));
  }
  useEffect(() => () => Object.values(pending.current).forEach(clearTimeout), []);

  async function go(i: number) {
    await flush();
    setIndex(i);
  }

  async function submit(confirmed = false) {
    if (unanswered && !confirmed) return setAskSubmit(true);
    setAskSubmit(false);
    setSubmitting(true);
    setSubmitError("");
    try {
      await flush();
      onSubmitted(await submitQuiz(courseId, quiz.id));
    } catch (err) {
      setSubmitError((err as Error).message);
      setSubmitting(false);
    }
  }

  if (submitting) {
    const shorts = quiz.questions.some((x) => x.type === "short");
    return <p className="rounded-2xl border border-line p-8 text-center text-neutral-300">{shorts ? "Grading your answers… (the model checks short answers)" : "Grading…"}</p>;
  }

  return (
    <div className="space-y-5">
      {quiz.note && <p className="text-sm text-amber-300">{quiz.note}</p>}
      <nav className="flex flex-wrap gap-1.5" aria-label="Questions">
        {quiz.questions.map((x, i) => (
          <button
            key={x.id}
            onClick={() => go(i)}
            aria-current={i === index}
            className={`h-8 w-8 rounded-lg text-xs ${i === index ? "bg-accent text-surface" : answered(x.id) ? "bg-raised text-neutral-200" : "border border-line text-neutral-500"}`}
          >
            {i + 1}
          </button>
        ))}
      </nav>

      <div className="rounded-2xl border border-line p-6">
        <p className="text-xs uppercase tracking-wide text-neutral-500">
          Question {index + 1} of {quiz.questions.length} · {q.type === "mc" ? "Multiple choice" : "Short answer"}
        </p>
        <p className="mt-2 text-lg">{q.question}</p>
        {q.type === "mc" ? (
          <div className="mt-4 space-y-2" role="radiogroup">
            {q.choices!.map((c, i) => (
              <button
                key={i}
                role="radio"
                aria-checked={answers[q.id]?.choiceIndex === i}
                onClick={() => choose(i)}
                className={`block w-full rounded-xl border px-4 py-3 text-left ${answers[q.id]?.choiceIndex === i ? "border-accent bg-accent/10" : "border-line hover:bg-raised"}`}
              >
                <span className="mr-2 text-neutral-500">{"ABCD"[i]}.</span>
                {c}
              </button>
            ))}
          </div>
        ) : (
          <textarea
            value={answers[q.id]?.text ?? ""}
            onChange={(e) => type(e.target.value)}
            maxLength={2000}
            rows={4}
            placeholder="Type your answer in a sentence or two…"
            className="mt-4 w-full rounded-xl border border-line bg-raised px-4 py-3 outline-none focus:border-accent"
          />
        )}
      </div>

      {askSubmit && (
        <ConfirmDialog
          title="Submit quiz?"
          message={`${unanswered} question${unanswered === 1 ? " is" : "s are"} unanswered and will count as wrong. Submit anyway?`}
          confirmLabel="Submit"
          danger={false}
          onConfirm={() => submit(true)}
          onCancel={() => setAskSubmit(false)}
        />
      )}
      {saveError && <p className="text-sm text-red-400">{saveError}</p>}
      {submitError && <p className="text-sm text-red-400">{submitError}</p>}
      <div className="flex items-center justify-between">
        <button onClick={() => go(index - 1)} disabled={index === 0} className="rounded-lg px-4 py-2 text-sm hover:bg-raised disabled:opacity-30">← Back</button>
        {index < quiz.questions.length - 1 ? (
          <button onClick={() => go(index + 1)} className="rounded-lg bg-raised px-4 py-2 text-sm hover:bg-line">Next →</button>
        ) : (
          <button onClick={() => submit()} className="rounded-lg bg-accent px-5 py-2 text-sm font-medium text-surface hover:bg-accent-hover">Submit quiz</button>
        )}
      </div>
    </div>
  );
}
