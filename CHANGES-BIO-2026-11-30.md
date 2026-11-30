# General Biology App — v2.7.0 (2026-11-30)

## Term Exam batay sa Least Learned + Paper Answers

- **data/biol1-te.json / biol2-te.json** — naging *pool* (138 at 96 tanong). Ang `defaultIds` ay ang dating 60 tanong. 114 bagong tanong (`te-p01…`): 3 bawat ST competency (2 LOTS + 1 HOTS). **Pakibasa at i-check ang mga bagong tanong.**
- **assets/js/exam-blueprint.js** (bago) — Top 5 least learned (ST1 + ST2, lahat ng section) +3 items bawat isa; binabawasan ang mga competency na pinakamarami (min. 1). Laging 60 items, 70% LOTS / 30% HOTS.
- **teacher/tos-generator.html** — Term Exam: Draft → **Finalize TE** (naka-save sa cloud). May ★ ang least learned sa TOS at Word.
- **teacher/print-exam.html/.js, item-analysis.html, student/assessments/te.html** — ginagamit ang finalized na TE (kung wala pa: default 60).
- **teacher/paper-answers.html** (bago) — i-type ang letra ng sagot sa papel (Set A/B) → may breakdown kaya lalabas sa Item Analysis. Card sa Teacher Dashboard.
- **backend Code.gs v5.2.0** — `getExamBlueprint`, `saveExamBlueprint`, `clearExamBlueprint` (sheet *ExamBlueprints*). **Kailangang i-redeploy.**
