/**
 * Parse-only check of the real corpus: no database, no models. For each file it reports chunk
 * counts, table chunks, chunks over the size limit and text integrity (reference sentences from
 * eval/real/sentences.json, taken with a different extractor, found intact in the chunks).
 *
 *   node eval/real/parse-check.ts [file ...] [--broken] [--dump <file>]
 *
 * --broken lists the reference sentences that were not found; --dump prints one file's chunks.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normaliseForMatch } from "../../src/lib/text.ts";
import type { ParsedDocument } from "../../src/modules/ingestion/blocks.ts";
import { chunkBlocks, DEFAULT_CHUNKING } from "../../src/modules/ingestion/chunker.ts";
import { parseDocx } from "../../src/modules/ingestion/parsers/docx.ts";
import { parsePdf } from "../../src/modules/ingestion/parsers/pdf.ts";
import { parseMarkdown, parsePlainText } from "../../src/modules/ingestion/parsers/text.ts";

const here = dirname(fileURLToPath(import.meta.url));
const corpusDir = join(here, "../../test/corpus");
const refs = JSON.parse(readFileSync(join(here, "sentences.json"), "utf8")) as Record<
  string,
  string[] | undefined
>;

const args = process.argv.slice(2);
const showBroken = args.includes("--broken");
const dumpIdx = args.indexOf("--dump");
const dump = dumpIdx >= 0 ? args[dumpIdx + 1] : undefined;
const named = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--dump");
const files = named.length
  ? named
  : [
      "irs-p15-2026.pdf",
      "bert-naacl-2019.pdf",
      "uk-short-form-contract-v1.5A.docx",
      "rfc6585.txt",
      "k8s-deployment.md",
    ];
if (dump && !files.includes(dump)) files.push(dump);

async function parse(file: string): Promise<ParsedDocument> {
  const bytes = readFileSync(join(corpusDir, file));
  if (file.endsWith(".pdf")) return parsePdf(bytes, { maxPages: 500 });
  if (file.endsWith(".docx")) return parseDocx(bytes);
  if (file.endsWith(".md")) return parseMarkdown(bytes.toString("utf8"));
  return parsePlainText(bytes.toString("utf8"));
}

for (const file of files) {
  const t0 = Date.now();
  const parsed = await parse(file);
  const chunks = chunkBlocks(parsed.blocks);
  const ms = Date.now() - t0;
  const norm = chunks.map((c) => normaliseForMatch(c.content));
  const joined = norm.join(" ");
  const sample = refs[file] ?? [];
  const broken = sample.filter((s) => !joined.includes(normaliseForMatch(s)));
  const inChunk = sample.filter((s) => norm.some((c) => c.includes(normaliseForMatch(s)))).length;
  const tables = chunks.filter((c) => c.kind === "table").length;
  const overMax = chunks.filter((c) => c.content.length > DEFAULT_CHUNKING.maxChars).length;
  const maxLen = Math.max(0, ...chunks.map((c) => c.content.length));
  const pct = (n: number) =>
    sample.length ? `${String(Math.round((100 * n) / sample.length))}%` : "-";
  process.stdout.write(
    `${file.padEnd(36)} ${String(ms).padStart(6)} ms  chunks ${String(chunks.length).padStart(4)}  tables ${String(tables).padStart(4)}  over-max ${String(overMax).padStart(3)} (max ${String(maxLen)})  integrity text ${pct(sample.length - broken.length).padStart(4)} chunk ${pct(inChunk).padStart(4)}\n`,
  );
  if (showBroken) for (const s of broken) process.stdout.write(`    broken: ${s.slice(0, 140)}\n`);
  if (dump === file) {
    for (const c of chunks)
      process.stdout.write(
        `\n--- #${String(c.ordinal)} ${c.kind} p${String(c.pageStart)}-${String(c.pageEnd)} ${c.headingPath ?? ""}\n${c.content}\n`,
      );
  }
}
