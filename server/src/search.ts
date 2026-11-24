// Keyword search over one course's note chunks (MiniSearch, no embeddings).
// One index per course, built on first use and rebuilt when the course's notes change.
import MiniSearch from "minisearch";
import { listNotes } from "./routes/notes.js";
import type { Chunk } from "./types.js";

const STOP_WORDS = new Set(
  ("a an and are as at be but by can do does did for from had has have how i if in into is it its me my of on or " +
    "so than that the their them then there these they this to was we were what when where which who why will " +
    "with would you your about explain tell describe give define mean means please").split(" "),
);

type Entry = { signature: string; index: MiniSearch<Chunk>; chunks: Map<string, Chunk> };
const indexes = new Map<string, Entry>();

/** Lower-cases and drops stop words, so "what is the learning rate" searches for "learning rate". */
function processTerm(term: string): string | null {
  const t = term.toLowerCase();
  return t.length < 2 || STOP_WORDS.has(t) ? null : t;
}

async function getIndex(courseId: string): Promise<Entry> {
  const notes = await listNotes(courseId);
  // Notes are immutable once saved, so ids + upload times identify the set of notes.
  const signature = notes.map((n) => `${n.id}@${n.uploadedAt}`).sort().join("|");
  const cached = indexes.get(courseId);
  if (cached && cached.signature === signature) return cached;

  const index = new MiniSearch<Chunk>({
    fields: ["text", "fileName"],
    storeFields: [],
    processTerm,
    // Prefix/fuzzy only for longer words: short ones ("won", "cup") matched unrelated text.
    searchOptions: {
      boost: { text: 1, fileName: 0.5 },
      prefix: (term: string) => term.length >= 4,
      fuzzy: (term: string) => (term.length >= 5 ? 0.2 : 0),
      processTerm,
    },
  });
  const chunks = new Map<string, Chunk>();
  for (const note of notes) for (const c of note.chunks) chunks.set(c.id, c);
  index.addAll([...chunks.values()]);
  const entry = { signature, index, chunks };
  indexes.set(courseId, entry);
  return entry;
}

/** Forget a course's index (course deleted). */
export function dropIndex(courseId: string): void {
  indexes.delete(courseId);
}

/** Top-k chunks for a question. If nothing matches, retries once with only the question's longest words. */
export async function search(courseId: string, query: string, k = 6): Promise<Chunk[]> {
  const { index, chunks } = await getIndex(courseId);
  const run = (q: string) =>
    index
      .search(q)
      .slice(0, k)
      .map((r) => chunks.get(r.id as string))
      .filter((c): c is Chunk => !!c);
  let hits = run(query);
  if (!hits.length) {
    const longest = (query.match(/[\p{L}\p{N}]{4,}/gu) ?? []).sort((a, b) => b.length - a.length).slice(0, 3);
    if (longest.length) hits = run(longest.join(" "));
  }
  return hits;
}
