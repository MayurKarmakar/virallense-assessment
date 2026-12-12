import { fileTypeFromBuffer } from "file-type";
import type { FileKind } from "@docchat/shared";
import { AppError } from "../../lib/errors.ts";

export const SUPPORTED = "PDF, Word (.docx), Markdown (.md) and plain text (.txt)";

/**
 * Decide the file type from its bytes, not its name or the browser's Content-Type. Binary formats
 * are identified by magic bytes; text files have none, so they must be valid UTF-8 without NUL
 * bytes, and only then does the extension pick Markdown vs plain text.
 */
export async function sniffFileKind(bytes: Buffer, filename: string): Promise<FileKind> {
  if (bytes.length === 0) throw new AppError("bad_request", "The file is empty.");
  const detected = await fileTypeFromBuffer(bytes);
  if (detected) {
    if (detected.ext === "pdf") return "pdf";
    if (detected.ext === "docx") return "docx";
    throw new AppError(
      "unsupported_media_type",
      `This looks like a .${detected.ext} file. Supported: ${SUPPORTED}.`,
    );
  }
  if (!isUtf8Text(bytes)) {
    throw new AppError(
      "unsupported_media_type",
      `This file type isn't supported. Supported: ${SUPPORTED}.`,
    );
  }
  return /\.(md|markdown)$/i.test(filename) ? "md" : "txt";
}

function isUtf8Text(bytes: Buffer) {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function decodeText(bytes: Buffer) {
  return new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
}
