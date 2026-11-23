## 8. Extras (only after Slice 6 passes)
In this order, each as its own mini-slice with the same loop:
1. More file types: CSV/XLSX (`xlsx`), HTML (`cheerio`), images/scanned PDFs (`tesseract.js`, slow; show progress)
2. Weak topics: save wrong quiz answers with their source, list the most-missed, "Quiz my weak spots"
3. Teach-back: the user explains a concept → a score out of 10, what was right, what was missing, with citations
4. Flashcards: generate from notes, flip, mark known/unknown
5. Study streak: count days with activity, show a 🔥 streak badge

---


## 9. Demo-day checklist
- [ ] PC on, sleep set to Never, Bionic running with Qwen loaded, Local Model API on
- [ ] `npm run dev` running; app opens at `http://localhost:5173`
- [ ] Demo script (Slice 6) rehearsed twice that morning
- [ ] Backup screen recording of the full demo ready on the laptop and a USB stick
- [ ] Sample course seeded; no test junk in the course list
- [ ] Slides open: problem, solution, demo, architecture, Claude comparison, what I learned, what's next


## 10. Risks and what we do about them
| Risk | Sign | Response |
|---|---|---|
| Model slow (big quizzes) | > 60 s per quiz | Batches of 5, progress text, default to 5 questions |
| Model API not reachable | health shows the model unreachable | Re-check Step P; LM Studio fallback |
| Model returns bad JSON | parse errors | Fence stripping, validation, one retry |
| `<think>` text leaking | UI shows reasoning | Filter in llm.ts (plan/03-core-modules.md) |
| Keyword search misses | "notes don't cover" on covered topics | Fallback retry query; Eyad tests with real questions |
| Scanned PDFs | charCount 0 | Clear error now; OCR in Extras |
| Running out of time | slice > 1 day late | Use the cut lines in plan/00-overview.md |
