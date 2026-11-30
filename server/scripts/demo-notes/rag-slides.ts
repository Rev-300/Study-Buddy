// Demo note 2 (becomes a PowerPoint deck): one array of paragraphs per slide. Original text.
export const ragSlides: string[][] = [
  ["Lecture 2: Retrieval-Augmented Generation (RAG)", "Answering questions from your own documents"],
  [
    "The problem",
    "A model only knows what was in its training data.",
    "It has never seen your lecture notes, so on its own it cannot answer questions about them.",
    "Fine-tuning on every student's notes would be slow and expensive, and notes change every week.",
  ],
  [
    "The idea of RAG",
    "Retrieve: find the passages in your documents that relate to the question.",
    "Augment: put those passages into the prompt, together with the question.",
    "Generate: the model writes an answer using the passages it was given.",
    "No retraining is needed: new documents are usable as soon as they are added.",
  ],
  [
    "Step 1: Chunking",
    "Documents are split into chunks of a few hundred words.",
    "Small chunks make search precise; overlapping chunks keep sentences that cross a boundary.",
    "Each chunk remembers where it came from (file and page or slide), so answers can cite it.",
    "A chunk should never span two pages or slides, or the citation would be wrong.",
  ],
  [
    "Step 2: Retrieval",
    "Keyword search ranks chunks by the words they share with the question (for example BM25).",
    "Embedding search turns text into vectors and finds chunks with similar meaning, even with different words.",
    "Keyword search is simple, fast and needs no extra model; embeddings handle synonyms better.",
    "Only the top few chunks are sent, because the context window is limited.",
  ],
  [
    "Step 3: The prompt",
    "System rules: answer only from the excerpts, cite every claim, and say so if the excerpts don't cover it.",
    "Excerpts: each one labelled with its source tag, such as [lecture2.pptx slide 4].",
    "Question: the student's question, plus a few earlier messages for follow-up questions.",
  ],
  [
    "Citations",
    "Each claim in the answer ends with the tag of the excerpt it came from.",
    "Readers can check an answer instead of trusting it blindly.",
    "A good app only shows sources that were really sent to the model.",
  ],
  [
    "When RAG goes wrong",
    "Retrieval misses: the right chunk is not found, so the model says the notes don't cover it.",
    "Wrong chunk: an unrelated passage is retrieved and the model stretches it to fit.",
    "Over-strict answers: the model refuses even though the notes state the fact.",
    "Fixes: better chunking, stop-word removal, retrying with key words, and clear prompt rules.",
  ],
  [
    "Summary",
    "RAG = retrieve relevant chunks, add them to the prompt, generate a grounded answer.",
    "It is cheaper and more up to date than fine-tuning for document questions.",
    "Chunk size, retrieval method and prompt rules decide the quality of the answers.",
    "Citations make answers checkable and reduce hallucinations.",
  ],
];
