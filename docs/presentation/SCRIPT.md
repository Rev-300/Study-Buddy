# Study Buddy: 10-minute presentation script

**Total: exactly 10:00.** The clock column is where you should be when you *leave* each slide.
Say these lines in your own words. **Bold** = the one thing not to forget on that slide.

| # | Slide | Time | Clock |
|---|---|---|---|
| 1 | Cover | 0:20 | 0:20 |
| 2 | The problem | 0:40 | 1:00 |
| 3 | What it does | 0:35 | 1:35 |
| 4 | Why it's an agent | 0:45 | 2:20 |
| 5 | Demo video | 2:30 | 4:50 |
| 6 | How it works | 0:45 | 5:35 |
| 7 | Model and hardware | 0:40 | 6:15 |
| 8 | Challenges | 0:45 | 7:00 |
| 9 | How I built it | 0:45 | 7:45 |
| 10 | In numbers | 0:15 | 8:00 |
| 11 | What I learned | 0:40 | 8:40 |
| 12 | Course reading | 0:35 | 9:15 |
| 13 | What's next | 0:25 | 9:40 |
| 14 | Questions | 0:20 | 10:00 |

**Checkpoints:** start the video by **2:20**. Leave slide 9 by **7:45**.
Behind? Shorten slide 8 to two challenges and slide 13 to one sentence. Ahead? Add a challenge on slide 8.

---

### 1. Cover (0:20)
"Hi, I'm Eyad. This is **Study Buddy, a local AI study agent**. It answers questions from your own course notes, and everything runs on my own PC with an open model."

### 2. The problem (0:40)
"Three problems. My notes are scattered across PDFs, slides and Word files. General chatbots make things up and don't cite *my* course. And cloud AI tools upload your notes to someone else's servers.
So my goal: **answers only from my notes, with the page they came from, on my own computer.**"

### 3. What it does (0:35)
"Each course is its own space. You upload notes, ask questions and get **answers with citations**, quiz yourself, and get anything explained more simply. You'll see all of it in the demo."

### 4. Why it's an agent (0:45)
"In Lab 1 we separated agents from chatbots. A chatbot just replies. Study Buddy **perceives, decides and acts**.
It *perceives* by reading the notes with a search tool. It *decides* whether the notes really answer the question, and says 'your notes don't cover that' instead of guessing. And it *acts*: it writes quizzes, grades them and saves the results."

### 5. Demo (2:30)
Before you click play (15 seconds):
"This is recorded. The model runs on my own graphics card: about 20 tokens a second with tuned settings, and a quiz still takes a minute to write, so I sped up the waiting."
**Click the video once to start it (2:15).** Narrate lightly as it plays:
- "Here's the home screen, and my AI Lab course."
- "I ask about hallucinations… the answer streams in, and **every claim has a citation**."
- "Clicking a citation shows the exact excerpt from my notes."
- "Explain simpler gives an analogy and an example."
- "And a quiz: multiple choice plus a short answer, graded with feedback."

### 6. How it works (0:45)
"Left to right: notes are split into chunks that remember their page or slide. A keyword search picks the best chunks for each question. Those go to the model with strict rules: answer only from these, cite everything, or say they don't cover it. The model runs on my PC and the answer streams back.
This is called **retrieval-augmented generation**. I didn't train anything."

### 7. Model and hardware (0:40)
"I first tried the 27-billion-parameter model. It didn't fit in my 8 GB graphics card and crawled at 2 to 3 tokens a second. The 9B version, compressed to 4 bits, fits.
Then a surprise: the server's default settings slowed it to 3 tokens a second too. **Fixing two settings made it about 7 times faster**, around 20."

### 8. Challenges (0:45)
Pick three rows, one sentence each:
- "Speed: the smaller model, and turning off the model's 'thinking'."
- "Hallucination: it only gets excerpts from my notes and must cite them. At first it was *too* strict and refused things the notes did say, so I tuned the rules."
- "Quizzes come back as JSON, and a small model sometimes breaks it, so every question is checked and retried once."

### 9. How I built it (0:45)
"I want to be open about this, since the syllabus asks us to cite AI use. **I didn't write the code myself. I directed AI agents.** I made every decision, over 80 of them, logged. Claude Code wrote the code in seven slices, and a separate AI reviewer tried to break each one with tests before it could ship.
That's this course's topic in practice: **AI agents at work, with a human in charge.**"

### 10. In numbers (0:15)
"Seven slices, about **600 automated tests**, more than 50 bugs caught and fixed, and **zero notes sent to the cloud**." (Your buffer slide: go faster here if you're behind.)

### 11. What I learned (0:40)
"**The hard part wasn't the code.** Running locally is a real trade-off: privacy against speed. Guardrails like citations mattered more than a smarter model. Retrieval beats retraining for your own notes. And managing AI agents is a skill of its own."

### 12. Course reading (0:35)
"The reading that fit best is Chowa et al., a review of LLMs as agents and tool users. One of the main open challenges they name is **unverifiable reasoning**: agents answer, but you can't see why or check it. They call for agents with clear, verifiable reasoning.
Study Buddy is my small, practical answer: **every claim cites its page, you can click to check it, and it says when the notes don't cover something.**"

### 13. What's next (0:25)
"If I had more time: more file types including scanned notes, a 'quiz my weak spots' mode, teach-back where you explain something and it grades you, flashcards, and a study streak. **All still running locally.**"

### 14. Questions (0:20)
"The code is public on GitHub, and the README walks you through running it yourself. Thank you! Any questions?"

---

### Likely questions
- **Why not just use ChatGPT or NotebookLM?** Privacy, it works offline, it's free, and the assignment was an agent on a *local* open model.
- **How accurate is it?** It only answers from your notes, cites every claim, and says when the notes don't cover something.
- **Did you write the code?** No. Claude Code did. I planned it, made every decision, and directed the testing.
- **Is it really an agent?** A focused one: it uses a tool, makes decisions and takes actions, but follows fixed steps on purpose, because a small model is more reliable with guardrails.
