# Study Buddy: simple presentation script

**How to use this:** for each slide, read the **title on the screen**, say the short lines, then say the **Next** line. It leads you into the next slide.
**If you blank:** look at the **Stuck?** word, take a breath, and say one sentence about it. Pausing is fine. Nobody can tell.

| # | Slide | Time | Be here by |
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

**Two checks:** press play on the video by **2:20**. Be on slide 10 by **7:45**.

---

### 1. Cover (20 sec)
- "Hi, I'm Eyad."
- "This is Study Buddy. It's an AI that helps you study from your own notes."
- "And it runs completely on my own computer."

**Next:** "So, why did I build it?"
**Stuck?** *own notes, own computer*

### 2. The problem (40 sec)
- "Studying from my notes was hard, for three reasons."
- "One: my notes are all over the place, in PDFs, slides and Word files."
- "Two: chatbots like ChatGPT sometimes make things up, and they don't use my notes."
- "Three: online AI tools upload your notes to someone else's servers."
- "So I wanted answers only from my notes, showing the page they came from."

**Next:** "Here's what Study Buddy does."
**Stuck?** *messy notes, made-up answers, privacy*

### 3. What it does (35 sec)
- "You make a course, like AI Lab, and upload your notes."
- "You can ask questions, and every answer shows where it came from."
- "It can quiz you, and it can explain things more simply."

**Next:** "Now, this course is about agents. So is this an agent?"
**Stuck?** *upload, ask, quiz, explain*

### 4. Why it's an agent (45 sec)
- "A chatbot just talks. An agent does things."
- "Study Buddy does three things. It reads your notes and searches them."
- "It decides if the notes really answer the question. If not, it says so instead of guessing."
- "And it acts: it writes quizzes and grades them."

**Next:** "Let me show you."
**Stuck?** *reads, decides, acts*

### 5. Demo video (2 min 30 sec)
Before you press play:
- "This video is recorded, because the AI runs on my own computer and the waiting parts are slow. I sped those up."

**Click the video once to start it.** It runs 2:15. Say short things as it plays:
- "This is the home screen, and my AI Lab course."
- "I ask about hallucinations… and the answer comes in."
- "See these little tags? Each one shows which page that sentence came from."
- "If I click one, I see the exact text from my notes."
- "Explain simpler gives me an easier version, with an example."
- "And here's a quiz. I answer it, submit, and get my score and feedback."

**Next:** "So how does it actually work?"
**Stuck?** Just describe what's on the screen.

### 6. How it works (45 sec)
- "Follow the arrows from left to right."
- "First, it splits my notes into small pieces and remembers which page each piece is from."
- "When I ask something, it finds the pieces that match my question."
- "It gives only those pieces to the AI, with rules: use only these, and show where each fact came from."
- "So it finds the right notes first, then answers. I didn't have to train the AI at all."

**Next:** "Now, which AI did I use?"
**Stuck?** *split, find, answer*

### 7. Model and hardware (40 sec)
- "I'm using an open AI model called Qwen, running on my own gaming PC."
- "First I tried a big version. It was way too slow, because it didn't fit on my graphics card."
- "So I switched to a smaller version that fits."
- "Then I changed two settings and it got seven times faster."

**Next:** "That wasn't the only problem I hit."
**Stuck?** *big = slow, small = fits, 7× faster*

### 8. Challenges (45 sec)
Pick any three. One sentence each:
- "Speed: I fixed it with the smaller model."
- "Made-up answers: it can only use my notes, and has to show the page."
- "At first it was too careful and said 'not in your notes' even when it was. So I fixed the rules."
- "Quizzes sometimes came out broken, so now every question gets checked."

**Next:** "Now, how did I build all this?"
**Stuck?** *speed, made-up answers, broken quizzes*

### 9. How I built it (45 sec)
- "I want to be honest: I didn't type the code myself."
- "I was like the boss of a team of AI agents."
- "I made all the decisions: what it does, how it looks, how it works."
- "One AI wrote the code. A second AI tried to break it, and nothing passed until every test worked."
- "That's actually what this course is about: AI agents at work, with a person in charge."

**Next:** "Here's the project in numbers."
**Stuck?** *I was the boss, one AI built, one AI tested*

### 10. In numbers (15 sec)
- "About six hundred tests. Over fifty bugs found and fixed."
- "And zero notes ever sent to the internet."

**Next:** "Here's what I learned."
**Stuck?** Read the big numbers.

### 11. What I learned (40 sec)
- "The hard part wasn't the code. It was deciding exactly what the app should do."
- "Running AI on your own computer is private, but slower."
- "Making the AI show its sources mattered more than having a smarter AI."
- "And managing AI agents is a real skill."

**Next:** "This connects to one of our readings."
**Stuck?** *private but slower, sources matter, managing AI*

### 12. Course reading (35 sec)
- "The reading that fits best is Chowa and others, about AI agents that use tools."
- "One big problem they point out: you often can't check *why* an AI gave its answer."
- "Study Buddy is my answer to that. Every sentence shows its page, so you can check it yourself."

**Next:** "If I had more time, here's what I'd add."
**Stuck?** *can't check AI → every sentence shows its page*

### 13. What's next (25 sec)
- "More file types, like scanned notes."
- "A mode that quizzes you on what you got wrong."
- "Flashcards, and a daily study streak."
- "And it would all still run on my own computer."

**Next:** "That's Study Buddy."
**Stuck?** Read the cards on screen.

### 14. Questions (20 sec)
- "The code is on GitHub, and anyone can try it."
- "Thank you! Any questions?"

---

### If they ask…
- **"Why not just use ChatGPT?"** "Mine is private, free, works offline, and only uses your own notes."
- **"Is it accurate?"** "It only uses your notes, shows the page for every sentence, and says when it doesn't know."
- **"Did you write the code?"** "No, an AI wrote it. I planned it, made every decision, and checked the testing."
- **"Is it really an agent?"** "Yes. It searches, decides and acts. It just follows fixed steps, which makes it more reliable."

---

### Cue card (practice with just this once you know it)

1. **Cover:** Eyad · Study Buddy · own notes, own computer
2. **Problem:** messy notes · made-up answers · privacy
3. **What it does:** upload · ask · quiz · explain
4. **Agent:** reads · decides · acts
5. **Demo:** recorded (slow parts sped up) · describe the screen
6. **How it works:** split · find · answer · no training
7. **Model:** big = slow · small = fits · 7× faster
8. **Challenges:** speed · made-up answers · broken quizzes
9. **Built it:** I was the boss · one AI built · one AI tested
10. **Numbers:** 600 tests · 50+ bugs · 0 notes online
11. **Learned:** the hard part wasn't code · private but slower · sources matter
12. **Reading:** Chowa · can't check AI → every sentence shows its page
13. **Next:** scanned notes · weak-spot quizzes · flashcards · streak
14. **Questions:** GitHub · thank you
