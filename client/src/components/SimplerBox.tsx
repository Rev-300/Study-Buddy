// "Explain simpler" button and the inline simpler explanation box below a chat answer or quiz explanation (DECISIONS #76–77).
import AnswerMarkdown from "./AnswerMarkdown";

type Props = {
  simpler?: string;
  streaming?: boolean;
  error?: string;
  onExplain: () => void;
  onStop?: () => void;
};

export default function SimplerBox({ simpler, streaming, error, onExplain, onStop }: Props) {
  const showBox = Boolean(simpler || streaming || error);

  return (
    <div className="mt-2.5">
      {!showBox && (
        <button
          type="button"
          onClick={onExplain}
          className="rounded-lg border border-line px-2.5 py-1 text-xs text-neutral-300 hover:border-accent hover:text-accent"
        >
          Explain simpler
        </button>
      )}

      {showBox && (
        <div className="rounded-xl border border-line bg-raised/60 p-3.5 text-sm">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-accent">Simpler explanation</span>
            {streaming ? (
              onStop && (
                <button type="button" onClick={onStop} className="text-xs text-neutral-400 hover:text-neutral-200">
                  Stop
                </button>
              )
            ) : (
              <button type="button" onClick={onExplain} className="text-xs text-neutral-400 hover:text-accent">
                Explain again
              </button>
            )}
          </div>
          {simpler ? (
            <div className="answer leading-relaxed text-neutral-200">
              <AnswerMarkdown>{simpler}</AnswerMarkdown>
              {streaming && <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-accent align-middle" />}
            </div>
          ) : (
            streaming && <p className="text-neutral-400">Re-explaining in simpler words…</p>
          )}
          {error && <p className="mt-2 rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-xs text-red-300">{error}</p>}
        </div>
      )}
    </div>
  );
}
