// One quiz: shows writing progress, then taking it, then the results — depending on its status.
import { useCallback, useEffect, useState } from "react";
import { deleteQuiz, getQuiz } from "../../api";
import { Link, navigate } from "../../router";
import type { Quiz } from "../../types";
import ConfirmDialog from "../ConfirmDialog";
import QuizResults from "./QuizResults";
import QuizTake from "./QuizTake";

export default function QuizPage({ courseId, quizId }: { courseId: string; quizId: string }) {
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(() => {
    getQuiz(courseId, quizId).then(setQuiz).catch((e) => setError((e as Error).message));
  }, [courseId, quizId]);

  useEffect(load, [load]);

  // While the quiz is being written, check progress every 2 seconds.
  useEffect(() => {
    if (quiz?.status !== "generating") return;
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [quiz?.status, load]);

  const back = <Link to={`/course/${courseId}/quiz`} className="text-sm text-neutral-400 hover:text-neutral-100">← All quizzes</Link>;

  if (error) return <div className="space-y-3">{back}<p className="text-neutral-400">{error}</p></div>;
  if (!quiz) return <p className="text-neutral-500">Loading quiz…</p>;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        {back}
        <h2 className="truncate text-lg font-semibold" title={quiz.name}>{quiz.name}</h2>
      </div>
      {quiz.status === "generating" && <Writing quiz={quiz} />}
      {quiz.status === "failed" && (
        <div className="rounded-xl border border-red-900 bg-red-950/40 p-5 text-sm text-red-300">
          <p>{quiz.error}</p>
          <button
            onClick={() => setConfirmDelete(true)}
            className="mt-3 rounded-lg bg-red-600 px-3 py-1.5 text-white hover:bg-red-500"
          >
            Delete this quiz
          </button>
        </div>
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete quiz?"
          message={`Delete '${quiz.name}'? This can't be undone.`}
          onConfirm={() =>
            deleteQuiz(courseId, quiz.id)
              .then(() => navigate(`/course/${courseId}/quiz`))
              .catch((e) => {
                setConfirmDelete(false);
                setError((e as Error).message);
              })
          }
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      {quiz.status === "ready" && <QuizTake courseId={courseId} quiz={quiz} onSubmitted={setQuiz} />}
      {quiz.status === "submitted" && (
        <QuizResults
          courseId={courseId}
          quiz={quiz}
          onRetake={setQuiz}
          onSimpler={(questionId, simpler) =>
            setQuiz((q) => (q ? { ...q, questions: q.questions.map((x) => (x.id === questionId ? { ...x, simpler } : x)) } : q))
          }
        />
      )}
    </div>
  );
}

function Writing({ quiz }: { quiz: Quiz }) {
  const { done, total } = quiz.progress;
  const from = Math.min(done + 1, total);
  const to = Math.min(done + 5, total);
  return (
    <div className="rounded-2xl border border-line p-6 text-center" aria-live="polite">
      <p className="font-medium">Writing your quiz…</p>
      <p className="mt-1 text-sm text-neutral-400">
        {done === 0 ? `Writing questions ${from}–${to} of ${total}` : `Writing questions ${from}–${to} of ${total} (${done} done)`}
      </p>
      <div className="mx-auto mt-4 h-2 max-w-md overflow-hidden rounded bg-line">
        <div className="h-full bg-accent transition-all duration-700" style={{ width: `${Math.max(4, (done / total) * 100)}%` }} />
      </div>
      <p className="mt-3 text-xs text-neutral-500">About 15 seconds per question on the local model. You can leave this page; it keeps going.</p>
    </div>
  );
}
