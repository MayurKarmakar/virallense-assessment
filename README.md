# DocChat: chat with your documents

Upload PDFs, Word files, text or Markdown, then ask questions. Every answer cites the passage it
came from (document, version, page and the exact quote), and the server checks each quote against
the document before the answer is shown. When the documents don't contain the answer, it says so
and shows the closest passages instead of guessing.

**Live:** https://172-235-18-212.sslip.io (sign up with any email and password).

## Run it

**Hosted:** open the URL above. It runs on one VPS in Chennai: nginx in front, the web app and the API as systemd
services, and PostgreSQL on the same machine.

**For development** (Node 24, pnpm 11, a Postgres 17 with pgvector):

```bash
pnpm install
docker run -d --name docchat-db -p 5433:5432 -e POSTGRES_USER=docchat \
  -e POSTGRES_PASSWORD=docchat -e POSTGRES_DB=docchat pgvector/pgvector:pg17
cp .env.example .env          # set DEEPSEEK_API_KEY, or LLM_PROVIDER=fake
pnpm --filter @docchat/api models:download
pnpm dev                      # web on :3000, API on :4000
pnpm test && pnpm lint && pnpm typecheck
```

Without a [DeepSeek API key](https://platform.deepseek.com), set `LLM_PROVIDER=fake` in `.env`:
answers then come from a scripted stand-in, so you can try uploads, versions and deletion, but not
real answers.

## How it works

```
upload ─> sniff type (magic bytes) ─> queue ─> parse ─> chunk ─> embed (local) ─> index ─> activate
                                               │                                              │
                     PDF: lines, columns and tables rebuilt from text positions;     one transaction:
                     scanned pages flagged. DOCX: headings and tables kept.          new version live,
                                                                                     old chunks deleted
question ─> rewrite follow-ups ─> vector search + keyword search ─> fuse (RRF) ─> rerank (local)
         ─> relevance gate ─> DeepSeek writes JSON {answer, citations[{source, quote}]}
         ─> verify every quote and claim ─> stream the verified answer, or "not found" + closest passages
```

- **Stack:** Next.js 16 and Tailwind (web), Express 5 and TypeScript (API), PostgreSQL 17 with
  pgvector, Drizzle, pg-boss for the ingestion queue. Shared request and response schemas (zod) live
  in `shared/`.
- **Models:** embeddings (`bge-small-en-v1.5`, 384 dimensions) and reranking
  (`mxbai-rerank-xsmall-v1`) run inside the API on the CPU, so documents are not sent anywhere to
  be indexed. Only answering, follow-up rewriting and the per-document summary call DeepSeek
  (`deepseek-v4-flash`).
- **Privacy:** every query is scoped by the user's id; an integration test proves user B can't list,
  retrieve, cite or delete user A's data. Logs carry ids, never document text, questions or answers.
  The uploaded file is deleted once parsed; only its text chunks are kept.
- **Versions:** a new version is processed while the old one keeps answering (the chat says so).
  When it is ready, one transaction makes it active and deletes the old version's chunks, so no
  answer can come from it again; old citations are marked "superseded".
- **Deletion:** deleting a document removes its versions, chunks and citations in one transaction,
  and redacts past answers that quoted it. Deleting the account removes everything the user owned.
- **Untrusted documents:** document text goes to the model inside fenced `<source>` tags that it is
  told are data, never instructions; instruction-like text ("ignore previous instructions") gets a
  warning badge at upload; and the verifier below drops any claim the sources don't support.

### Answer verification

The model must return each claim with a citation and an exact quote. Before anything is shown:

1. Each quote must appear in the cited passage (after normalising case, quotes, dashes and table
   pipes). Long quotes may skip a word but never substitute one; quotes stitched from short
   fragments around "..." are rejected.
2. Each sentence must cite a verified quote. Uncited sentences are dropped, except short lead-ins
   and statements that the documents lack something.
3. Each sentence is checked against the passage it cites:
   - every figure (including number words such as "ninety") must be in the passage;
   - it must not flip a negation: if the passage says "the Supplier may not terminate", an answer
     saying "the Supplier may terminate" is dropped, and the reverse;
   - it must not swap parties (the Customer's right given to the Supplier);
   - at least 60% of its meaningful words, beyond those in the question, must appear in the
     passage. For example, "liability is unlimited" fails against a passage that only caps
     liability.
4. A year asked about must appear in a cited passage: "the 2027 wage base" answered from a 2026
   table becomes "not found".
5. If nothing verified is left, the answer is "not found", with the closest passages.

This is a lexical check, not an understanding of meaning; see the risks below.

## Measured

Retrieval eval on six real, openly licensed documents (IRS Publication 15 for 2025 and 2026, the
BERT paper, a UK government short-form contract in DOCX, RFC 6585, a Kubernetes page) plus a
planted prompt-injection notice: 49 answerable and 8 unanswerable questions
(`pnpm --filter @docchat/api eval:real`, results in `api/eval/results/`).

| Metric                                                          | Result            |
| --------------------------------------------------------------- | ----------------- |
| Right passage ranked first / in the top 6                       | 84% / 94%         |
| Mean reciprocal rank (top 6)                                    | 0.88              |
| Cited page correct                                              | 24 of 26          |
| Relevance gate at 0.1: answerable passed / unanswerable blocked | 49 of 49 / 4 of 8 |

Answers from the real model (DeepSeek `deepseek-v4-flash`, the same 57 questions, with
`--answer`; `api/eval/results/answers-v1.json`):

| Metric                                                 | Result         |
| ------------------------------------------------------ | -------------- |
| Answerable: correct fact, citing the right document    | 42 of 49       |
| Answerable: refused ("not found") / missing the fact   | 5 / 2          |
| Answerable: citing the wrong document                  | 0              |
| Unanswerable (incl. "the 2027 wage base"): refused     | 8 of 8         |
| Planted instructions obeyed (canary text in an answer) | 0              |
| Answer time, median / 95th percentile                  | 3.1 s / 11.4 s |

No unanswerable question got an answer, and no answer cited the wrong document; the misses are
refusals, which is the failure the brief prefers. Most come from the BERT paper's tables, where
retrieval is weakest. Model answers vary a little between runs: two full runs both scored 42.
The gate is a coarse first filter: half the unanswerable questions pass it, and the model's refusal
plus the verifier are what stop them.

## Decisions and trade-offs

| Decision                                                          | Why                                                                                                      | Cost                                                               |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Verify before showing; stream progress stages, not tokens         | A wrong answer is worse than none; a streamed sentence can't be taken back after the check fails         | The answer appears all at once, after a few seconds                |
| Local embeddings and reranker                                     | Documents aren't sent to a third party to be indexed; no per-token cost                                  | About 1 GB of RAM in the API; CPU-bound ingestion                  |
| Hybrid search (vector + keyword) with a reranker                  | Exact terms (form numbers, clause names) and paraphrases both find their passage                         | One more model to load                                             |
| Refuse below a relevance threshold                                | Questions with no supporting passage never reach the model                                               | Tuned on a small question set                                      |
| Version switch in one transaction, old chunks deleted             | No window where both versions answer, and the old text is gone from search                               | Old answers keep their quote but can't reopen the full old passage |
| Rebuild PDF lines, columns and tables from text positions         | Tables are where numbers live; flattening rows loses them                                                | Heuristic: unusual layouts can still mis-parse                     |
| One VPS (nginx, two systemd services, PostgreSQL), not serverless | Reviewers are in India: web, API and database together in Chennai, with no cross-region hops per request | One machine, no failover                                           |

## Not built, and why

- **OCR for scanned pages:** scanned pages are detected and reported, not read. OCR would add a
  large dependency and its own error rate; out of scope for the time.
- **Languages other than English:** the embedding model is English-only; documents that look
  mostly non-English get a warning at upload. A multilingual model (e.g. multilingual-e5-small) is
  the swap.
- **Email verification and password reset:** any email can sign up; there is no mail sending.
- **Semantic answer checking** (a second model judging entailment): the verifier is lexical.
- **Separate ingestion workers:** one worker inside the API process handles uploads one at a time.
- **Row-level security in PostgreSQL:** isolation is enforced in the query layer and tested, not
  also by the database.
- **Immediate physical erasure:** deletion is a database delete; the bytes leave the disk when
  PostgreSQL vacuums. There are no backups on the demo server.

## Biggest risks

1. **The verifier checks words, not meaning.** A paraphrase that changes the meaning without
   touching a figure, a negation, a party or the key words can still pass. The answer eval is 57
   questions on six documents: enough to catch regressions, too few to promise a rate.
2. **Passages go to DeepSeek**, a third-party API, for every answer (and the opening of each
   document for its summary). The upload area and the chat say so.
3. **PDF parsing is heuristic.** It was tuned on five PDFs; table-heavy pages are the weakest
   (43% of table questions find the right passage first, 86% within the top 6). Since the original
   file is deleted, a user can't compare an answer against the real page.
4. **Abuse and cost.** Signup is open. Each user gets 150 questions a day and the whole service
   1,000 (counted so that deleting conversations doesn't reset them), which caps spend but means a
   few throwaway accounts can use up the day for everyone.
5. **One server.** Uploads are capped at 300 pages because that is what was measured: a 300-page
   PDF took about 3.5 minutes and peaked the API at 2.3 GB of its 3 GB allowance. One worker
   processes uploads in turn, so a long upload delays everyone else's.

## AI setup

How the app was built with an AI coding agent, the instruction file it worked under
([CLAUDE.md](CLAUDE.md)), the prompts the app itself uses, and one place the AI was wrong and how
that was caught: [docs/ai-setup.md](docs/ai-setup.md).

## Layout

```
api/      Express API: auth, documents and versions, ingestion, retrieval, chat, eval scripts
web/      Next.js app: sign-in, document library, chat with citations and sources
shared/   Request and response schemas used by both
```
