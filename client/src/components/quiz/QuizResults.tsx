// After Submit: score, then every question with your answer, the right answer, feedback and citation (DECISIONS #75).
import { useEffect, useRef, useState } from "react";
import { citeTag, retakeQuiz, streamPost } from "../../api";
import type { Quiz, Verdict } from "../../types";
import CitationChips from "../CitationChips";
import ConfirmDialog from "../ConfirmDialog";
import SimplerBox from "../SimplerBox";

const BADGE: Record<Verdict, { label: string; cls: string }> = {
  correct: { label: "Correct", cls: "bg-emerald-900/60 text-emerald-300" },
  partial: { label: "Partly correct", cls: "bg-amber-900/60 text-amber-300" },
  wrong: { label: "Wrong", cls: "bg-red-900/60 text-red-300" },
};

type Props = { courseId: string; quiz: Quiz; onRetake: (q: Quiz) => void; onSimpler?: (questionId: string, simpler: string) => void };

export default function QuizResults({ courseId, quiz, onRetake, onSimpler }: Props) {
  const [error, setError] = useState("");
  const [askRetake, setAskRetake] = useState(false);
  const [simplerMap, setSimplerMap] = useState<Record<string, string>>({});
  const [explaining, setExplaining] = useState<Record<string, boolean>>({});
  const [explainErrors, setExplainErrors] = useState<Record<string, string>>({});
  const ctrls = useRef<Record<string, AbortController>>({});
  const score = quiz.score!;
  const grade = new Map(quiz.grades?.map((g) => [g.questionId, g]));
  const response = new Map(quiz.responses.map((r) => [r.questionId, r]));

  useEffect(() => {
    const initial: Record<string, string> = {};
    for (const q of quiz.questions) {
      if (q.simpler) initial[q.id] = q.simpler;
    }
    setSimplerMap(initial);
    setExplainErrors({});
    // Only re-seed when switching to a different quiz; concurrent updates to quiz.questions shouldn't wipe in-flight streams.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.id]);

  useEffect(() => () => Object.values(ctrls.current).forEach((c) => c.abort()), []);

  async function explain(questionId: string) {
    if (explaining[questionId]) return;
    const prev = simplerMap[questionId] ?? "";
    let full = "";
    let received = false;
    setExplainErrors((e) => ({ ...e, [questionId]: "" }));
    setExplaining((e) => ({ ...e, [questionId]: true }));
    const ctrl = new AbortController();
    ctrls.current[questionId] = ctrl;
    try {
      await streamPost(
        `/courses/${courseId}/explain`,
        { quizId: quiz.id, questionId },
        (ev) => {
          if (ev.type === "token") {
            full += ev.text;
            if (full.trim()) {
              received = true;
              setSimplerMap((m) => ({ ...m, [questionId]: full }));
            }
          }
          if (ev.type === "error") setExplainErrors((e) => ({ ...e, [questionId]: ev.error }));
        },
        ctrl.signal,
      );
      if (full.trim()) onSimpler?.(questionId, full);
    } catch (err) {
      setExplainErrors((e) => ({ ...e, [questionId]: (err as Error).message }));
    } finally {
      if (!received) setSimplerMap((m) => ({ ...m, [questionId]: prev }));
      delete ctrls.current[questionId];
      setExplaining((e) => ({ ...e, [questionId]: false }));
    }
  }

  async function retake() {
    setAskRetake(false);
    Object.values(ctrls.current).forEach((c) => c.abort());
    setSimplerMap({});
    setExplainErrors({});
    try {
      onRetake(await retakeQuiz(courseId, quiz.id));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line p-6 text-center">
        <p className="text-sm text-neutral-400">Your score</p>
        <p className="mt-1 text-4xl font-semibold">
          {score.points}/{score.total} <span className="text-2xl text-accent">· {score.percent}%</span>
        </p>
        <button onClick={() => setAskRetake(true)} className="mt-4 rounded-lg bg-raised px-4 py-2 text-sm hover:bg-line">Retake quiz</button>
        {error && <p className="mt-2 text-sm text-red-400">{error}</p>}
        {askRetake && (
          <ConfirmDialog
            title="Retake quiz?"
            message="Your current answers and score will be cleared."
            confirmLabel="Retake"
            danger={false}
            onConfirm={retake}
            onCancel={() => setAskRetake(false)}
          />
        )}
      </div>

      <ol className="space-y-4">
        {quiz.questions.map((q, i) => {
          const g = grade.get(q.id);
          const r = response.get(q.id);
          const yours = q.type === "mc" ? (r?.choiceIndex !== undefined ? q.choices![r.choiceIndex] : "") : (r?.text?.trim() ?? "");
          const right = q.type === "mc" ? q.choices![q.answerIndex!] : q.answer;
          return (
            <li key={q.id} className="rounded-2xl border border-line p-5">
              <div className="flex items-start justify-between gap-3">
                <p><span className="text-neutral-500">{i + 1}.</span> {q.question}</p>
                {g && <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${BADGE[g.verdict].cls}`}>{BADGE[g.verdict].label}</span>}
              </div>
              <dl className="mt-3 space-y-1.5 text-sm">
                <div><dt className="inline text-neutral-500">Your answer: </dt><dd className="inline">{yours || <em className="text-neutral-500">no answer</em>}</dd></div>
                {g?.verdict !== "correct" && <div><dt className="inline text-neutral-500">Correct answer: </dt><dd className="inline text-emerald-300">{right}</dd></div>}
                {g?.feedback && <div><dt className="inline text-neutral-500">Feedback: </dt><dd className="inline">{g.feedback}</dd></div>}
                {q.explanation && <div><dt className="inline text-neutral-500">Why: </dt><dd className="inline text-neutral-300">{q.explanation}</dd></div>}
              </dl>
              <CitationChips courseId={courseId} sources={[q.source]} answer={citeTag(q.source.fileName, q.source.location)} />
              <SimplerBox
                simpler={simplerMap[q.id]}
                streaming={!!explaining[q.id]}
                error={explainErrors[q.id]}
                onExplain={() => explain(q.id)}
                onStop={() => ctrls.current[q.id]?.abort()}
              />
            </li>
          );
        })}
      </ol>
    </div>
  );
}
