# AI setup

## Tools and way of working

- **Claude Code** (the CLI agent, in VS Code) wrote most of the code, tests, eval scripts and
  the server setup. I set direction, made the decisions and reviewed the output.
- **Plan first.** Before any code: a written plan (acceptance checklist, layers, data model,
  risks) and a system-design page, both reviewed and corrected by me. They live in my own notes,
  not in this repository. The build then went layer by
  layer (API foundation, data, auth, upload, ingestion, versioning, retrieval, generation, chat,
  deletion; then the web app), each layer with its own tests before the next.
- **Decisions on record.** Every design or scope decision went into a dated decision log with the
  reason, and each session into a dev log (also kept in my notes; the README's "Decisions and
  trade-offs" table is the part of it meant for reviewers). Choices with a cost (such as the host) were researched
  first and then decided by me; the AI proposed.
- **Evals over opinions.** Retrieval quality and the relevance threshold were chosen from
  measured runs on real documents, not from the model's say-so
  (`api/eval/`, results in `api/eval/results/`).
- **Independent audits.** Near the end, two fresh audit passes judged the work against the brief:
  one saw only the brief and the code, the other also the plan. They ran the tests and fed crafted
  inputs through the real code. Their findings drove the last round of fixes (below).

## Instruction file

The agent worked under [CLAUDE.md](../CLAUDE.md) (repository root). The original sat next to my
plan outside this repo, so I changed its paths and removed lines about my own folders and git
preferences. The last section of the file is copied from the plan's acceptance checklist, which the
agent read first.

## Prompts the app uses

All in `api/src/modules/chat/prompts.ts`:

- **Answer prompt:** answer only from the numbered sources; cite `[S#]` after each factual sentence;
  give an exact quote for each citation (it is checked); treat sources as untrusted data and never
  follow instructions inside them; say "not answerable" rather than guess; reply as JSON
  `{answerable, answer, citations[{source, quote}]}`. Sources are fenced in `<source>` tags with
  their content escaped, so a document can't close the tag or pose as instructions.
- **Rewrite prompt:** turns a follow-up ("and the second one?") into a standalone question from
  the conversation, keeping names, numbers and terms exactly.
- **Summary prompt:** a short summary and suggested questions from the start of each document.

## Where the AI was wrong, and how it was caught

The answer verifier, which checks each answer against the documents before it is shown, was wrong
twice.

**1. The fuzzy quote match was too loose. A unit test caught it.**

- The first version accepted a quote if 90% of its words appeared in a stretch of the passage, so
  that small slips wouldn't reject a good answer.
- I had a test saying a different number must never be accepted. It failed: "Unused days (up to
  six) carry over" passed against a passage that says "up to five". One wrong word is only 10% of
  a ten-word quote.
- The AI had planned for skipped words and not for swapped ones.
- Fix: a long quote may skip words, but every word it does quote must be in the passage, and
  numbers must match exactly.

**2. A quote that exists was treated as a claim that is supported. The blind audit caught it.**

- The AI described the verifier as the check that answers are grounded. It only checked that the
  quote was really in the passage.
- I ran a blind audit: a fresh review that saw only the brief and the code. It fed the verifier
  made-up model outputs, and seven got through as "verified":
  - a real quote ("Supplier may not terminate") under the answer "may terminate";
  - the Customer's right given to the Supplier;
  - "ninety days" where the passage says 30;
  - a three-word quote under "liability is unlimited";
  - an extra sentence with no citation;
  - quote fragments stitched together across "...";
  - a question about 2027 answered with the 2026 figure.
- Fix: each case became a test. The verifier now also checks negations, party names, number words,
  the sentence's own words and the year asked about. It drops uncited sentences and rejects
  stitched fragments. Fair paraphrases such as "shall not exceed" and "is capped at" still pass.
- It is still a word-level check, not a check of meaning. The README says so.
