import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MessageView } from "@/components/chat/message-view";
import { SourcesDrawer } from "@/components/chat/source-panel";
import { Sheet } from "@/components/ui/sheet";
import { citation, message } from "./fixtures";

describe("assistant messages", () => {
  it("renders [n] markers as buttons that open that source", async () => {
    const onOpenSources = vi.fn();
    const c = citation({ marker: 1 });
    const m = message({ citations: [c] });
    render(<MessageView message={m} onOpenSources={onOpenSources} />);
    const chip = screen.getAllByRole("button", { name: /Source 1: Policy\.pdf, p\. 4/ })[0];
    await userEvent.click(chip!);
    expect(onOpenSources).toHaveBeenCalledWith(m, c);
  });

  it("keeps the card to the answer: no source list or trust line inline", () => {
    render(<MessageView message={message()} onOpenSources={vi.fn()} />);
    expect(screen.queryByText(/Answered from/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Check the sources/)).not.toBeInTheDocument();
    expect(screen.queryByText(/“/)).not.toBeInTheDocument();
  });

  it("opens the whole source list from the sources button", async () => {
    const onOpenSources = vi.fn();
    const m = message();
    render(<MessageView message={m} onOpenSources={onOpenSources} />);
    await userEvent.click(screen.getByRole("button", { name: "1 source" }));
    expect(onOpenSources).toHaveBeenCalledWith(m);
  });

  it("styles not-found calmly and offers the closest passages as a separate drawer", async () => {
    const onOpenSources = vi.fn();
    const closest = citation({ kind: "closest", marker: 0, quote: "Leave is discussed here." });
    const m = message({
      status: "not_found",
      content: "I couldn't find this in your documents.",
      citations: [closest],
    });
    render(<MessageView message={m} onOpenSources={onOpenSources} />);
    expect(screen.getByText("Not found in your documents")).toBeInTheDocument();
    expect(screen.queryByText(/Leave is discussed here/)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Closest passages" }));
    expect(onOpenSources).toHaveBeenCalledWith(m);
  });

  it("shows a redacted answer as a plain note without citations", () => {
    render(
      <MessageView
        message={message({
          status: "redacted",
          content: "This answer was removed because its source document was deleted.",
          citations: [],
        })}
        onOpenSources={vi.fn()}
      />,
    );
    expect(screen.getByText(/source document was deleted/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows an error answer as an alert", () => {
    render(
      <MessageView
        message={message({
          status: "error",
          content: "The AI service is unavailable.",
          citations: [],
        })}
        onOpenSources={vi.fn()}
      />,
    );
    expect(within(screen.getByRole("alert")).getByText(/unavailable/)).toBeInTheDocument();
  });
});

describe("sources drawer", () => {
  function open(m: ReturnType<typeof message>, documents: never[] = []) {
    render(
      <Sheet open>
        <SourcesDrawer message={m} initial={null} documents={documents} />
      </Sheet>,
    );
  }

  it("holds the trust line, the source list and the verify note", () => {
    open(message());
    expect(screen.getByText("Answered from v3 of Policy.pdf, p. 4")).toBeInTheDocument();
    expect(screen.getByText(/Check the sources/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Policy\.pdf/ })).toBeInTheDocument();
  });

  it("marks a superseded source with the version it moved to", () => {
    const c = citation({ state: "superseded", versionNumber: 2 });
    const doc = {
      id: c.documentId ?? "",
      title: "Policy.pdf",
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-11T00:00:00.000Z",
      pendingVersion: null,
      activeVersion: { versionNumber: 3 },
    };
    // The row only reads documentId and activeVersion.versionNumber.
    open(message({ citations: [c] }), [doc as never]);
    expect(screen.getByText("From v2, now v3.")).toBeInTheDocument();
  });

  it("says closest passages are not an answer", () => {
    const closest = citation({ kind: "closest", marker: 0, quote: "Leave is discussed here." });
    open(message({ status: "not_found", content: "Not here.", citations: [closest] }));
    expect(screen.getByText(/not an answer/)).toBeInTheDocument();
    expect(screen.queryByText(/Generated from your documents/)).not.toBeInTheDocument();
  });
});
