import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dropzone } from "@/components/library/dropzone";
import type { UploadItem } from "@/components/library/use-uploads";
import { checkFile } from "@/lib/documents";

const noop = () => undefined;
const limits = { maxUploadBytes: 1024 * 1024 };
const file = (name: string, size = 100) => new File([new Uint8Array(size)], name);

describe("checkFile", () => {
  it("accepts supported types and rejects the rest, empty and oversized files", () => {
    expect(checkFile(file("a.pdf"), limits)).toBeNull();
    expect(checkFile(file("NOTES.MD"), limits)).toBeNull();
    expect(checkFile(file("a.png"), limits)).toMatch(/PDF, DOCX, TXT/);
    expect(checkFile(file("a.txt", 0), limits)).toMatch(/empty/);
    expect(checkFile(file("big.pdf", 2 * 1024 * 1024), limits)).toMatch(/limit is 1\.0 MB/);
  });
});

describe("Dropzone", () => {
  it("shows each file's state: uploading, refused with a reason, duplicate with a link", async () => {
    const items: UploadItem[] = [
      { key: "1", name: "a.pdf", state: "uploading" },
      {
        key: "2",
        name: "b.exe",
        state: "error",
        message: "Only PDF, DOCX, TXT and Markdown files are supported.",
      },
      {
        key: "3",
        name: "c.pdf",
        state: "error",
        message: "Already uploaded.",
        existingDocumentId: "doc-1",
      },
    ];
    const onView = vi.fn();
    const onDismiss = vi.fn();
    render(
      <Dropzone
        items={items}
        onFiles={noop}
        onDismiss={onDismiss}
        onViewExisting={onView}
        maxBytes={limits.maxUploadBytes}
      />,
    );
    expect(screen.getByText("Uploading…")).toBeInTheDocument();
    expect(screen.getByText(/Only PDF, DOCX/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "View the existing document" }));
    expect(onView).toHaveBeenCalledWith("doc-1");

    await userEvent.click(screen.getByRole("button", { name: "Dismiss b.exe" }));
    expect(onDismiss).toHaveBeenCalledWith("2");
  });

  it("passes every chosen file on, so uploads can run in parallel", async () => {
    const onFiles = vi.fn();
    render(
      <Dropzone
        items={[]}
        onFiles={onFiles}
        onDismiss={noop}
        onViewExisting={noop}
        maxBytes={undefined}
      />,
    );
    const files = [file("a.pdf"), file("b.docx")];
    await userEvent.upload(screen.getByLabelText("Choose files to upload"), files);
    expect(onFiles).toHaveBeenCalledWith(files);
  });

  it("disables choosing files when the document limit is reached", () => {
    render(
      <Dropzone
        items={[]}
        onFiles={noop}
        onDismiss={noop}
        onViewExisting={noop}
        maxBytes={undefined}
        disabledReason="You've reached the document limit."
      />,
    );
    expect(screen.getByRole("button", { name: "Choose files" })).toBeDisabled();
    expect(screen.getByText("You've reached the document limit.")).toBeInTheDocument();
  });
});
