import type { Citation, Message } from "@docchat/shared";

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

export function citation(over: Partial<Citation> = {}): Citation {
  return {
    id: uuid(),
    marker: 1,
    kind: "cited",
    documentId: uuid(),
    documentTitle: "Policy.pdf",
    versionId: uuid(),
    versionNumber: 3,
    pageStart: 4,
    pageEnd: 4,
    headingPath: "Leave > Annual",
    quote: "up to five days",
    state: "current",
    ...over,
  };
}

export function message(over: Partial<Message> = {}): Message {
  return {
    id: uuid(),
    role: "assistant",
    content: "You get up to five days [1].",
    status: "answered",
    citations: [citation()],
    createdAt: "2026-12-11T10:00:00.000Z",
    ...over,
  };
}
