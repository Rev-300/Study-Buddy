// Renders a model answer as Markdown, with citation tags like [lecture3.pdf p.12] shown as small tags.
import ReactMarkdown from "react-markdown";

// The tag formats the server's citeTag() produces: p.N, slide N, lines A-B, §Section.
const TAG = /\[([^[\]\n]+? (?:p\.\d+|slide \d+|lines \d+-\d+|§[^\]\n]+))\]/g;

/** Turns each citation tag into a link with a marker href, which `a` below draws as a tag. */
function markCitations(text: string): string {
  return text.replace(TAG, (_m, inner: string) => `[${inner.replace(/[[\]]/g, "")}](#cite:${encodeURIComponent(inner)})`);
}

type Props = { children: string; onCite?: (tag: string) => void };

/** With onCite, a citation tag is a button that opens its excerpt (same as the chips below). */
export default function AnswerMarkdown({ children, onCite }: Props) {
  return (
    <ReactMarkdown
      components={{
        a: ({ href, children: label, ...rest }) =>
          href?.startsWith("#cite:") ? (
            onCite ? (
              <button type="button" className="cite" title="Show this excerpt" onClick={() => onCite(`[${decodeURIComponent(href.slice(6))}]`)}>
                {label}
              </button>
            ) : (
              <span className="cite" title="Source in your notes">
                {label}
              </span>
            )
          ) : (
            <a href={href} {...rest} target="_blank" rel="noreferrer">
              {label}
            </a>
          ),
      }}
    >
      {markCitations(children)}
    </ReactMarkdown>
  );
}
