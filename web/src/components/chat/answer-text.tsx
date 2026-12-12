import { Fragment } from "react";
import type { Citation } from "@docchat/shared";
import { splitAnswer } from "@/lib/citations";
import { CitationChip } from "./citation-chip";

/** Answer text with every `[n]` marker turned into a clickable chip. */
export function AnswerText({
  content,
  citations,
  onOpen,
}: {
  content: string;
  citations: readonly Citation[];
  onOpen: (c: Citation) => void;
}) {
  return (
    <div className="leading-relaxed whitespace-pre-wrap">
      {splitAnswer(content, citations).map((seg, i) =>
        seg.type === "text" ? (
          <Fragment key={i}>{seg.text}</Fragment>
        ) : seg.citation ? (
          <CitationChip key={i} citation={seg.citation} onOpen={onOpen} />
        ) : null,
      )}
    </div>
  );
}
