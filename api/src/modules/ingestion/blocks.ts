/** Structure every parser produces and the chunker consumes. Page is null for formats without pages. */
export type Block =
  | { kind: "heading"; text: string; level: number; page: number | null }
  | { kind: "paragraph"; text: string; page: number | null }
  /** lastPage is set when a table continues across a page break and was stitched together. */
  | { kind: "table"; rows: string[][]; page: number | null; lastPage?: number };

export interface ParsedDocument {
  blocks: Block[];
  pageCount: number | null;
  /** Pages with (almost) no extractable text: usually scans. OCR is out of scope. */
  pagesWithoutText: number[];
}

/** A problem with the file itself. The message is shown to the user as the reason ingestion failed. */
export class IngestError extends Error {
  override name = "IngestError";
}
