# Kickoff brief — paste this into a fresh Claude Code session as the first message

> Note (Nov 23): Claude Code is the developer. The local Qwen model in Bionic powers the app at runtime only.

---

Hi. You're going to build an app with me over the next week, and you'll be doing all of the coding.

**The project:** Study Buddy, a web app for my university AI Lab course. Students create a course (Math, History…), upload their notes to it, and then:
- chat with their notes in multiple saved chats per course, with answers that stream in and cite the exact file and page or slide
- take multiple-choice quizzes generated from the notes
- get hard concepts re-explained simply

I present it live to my class in about a week.

**Your role:** you're the developer. I'm the product owner. You build; I decide.

**The files that run this project** (all in the repo root, `study-buddy` on this PC):
- `AGENTS.md`: your rules, the stack, the workflow and the git rules. Follow it exactly.
- `PROGRESS.md`: the vertical slices, in order, with acceptance checks.
- `DECISIONS.md`: every decision I've already made. Never re-ask these.
- `BRIEF.md`: this message.

**How we work:** one vertical slice at a time, each one working end to end before moving on. For each slice: plan it, ask me numbered questions with options and your pick, then wait. After I answer: record the answers, build, commit per logical change, run it to verify, update PROGRESS.md, push. Repeat until every core slice is done and the full demo works.

**Before we start, do these checks and show me the actual results:**
1. Read `AGENTS.md`, `PROGRESS.md` and `DECISIONS.md`. Summarise the workflow back to me in 5 lines.
2. Prove you can work with files: create `scratch/hello.txt` containing "ok", read it back, change it to "ok 2", read it again, then ask me before deleting it.
3. Prove you can run commands: run `node -v`, `npm -v`, `git --version` and `git remote -v` in the repo and paste the output.
4. Tell me plainly which of these you can't do. If you don't have a tool for something, say so. Don't pretend.

Once all four pass, start Slice 0: give me the plan and your numbered questions, then stop and wait for my answers.
