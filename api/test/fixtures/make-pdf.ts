import { PDFDocument, StandardFonts } from "pdf-lib";

export interface PdfSpec {
  pages: PageSpec[];
  footer?: string; // "{n}" is replaced with the page number
}

export type PageItem =
  | { kind: "heading"; text: string; size?: number }
  | { kind: "para"; lines: string[] }
  | { kind: "table"; rows: string[][]; colX: number[]; align?: ("left" | "right")[] }
  | { kind: "gap"; height: number }
  /** Two text columns sharing baselines, like a journal page: left at x=72, right at x=320. */
  | { kind: "columns"; left: string[]; right: string[] };

export interface PageSpec {
  items: PageItem[];
}

/** Draws text at known positions so the layout parser can be tested against a real PDF. */
export async function makePdf(spec: PdfSpec): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const [index, pageSpec] of spec.pages.entries()) {
    const page = pdf.addPage([612, 792]);
    let y = 740;
    for (const item of pageSpec.items) {
      switch (item.kind) {
        case "heading": {
          const size = item.size ?? 16;
          page.drawText(item.text, { x: 72, y, size, font: bold });
          y -= size * 1.8;
          break;
        }
        case "para":
          for (const line of item.lines) {
            page.drawText(line, { x: 72, y, size: 10, font });
            y -= 13;
          }
          y -= 8;
          break;
        case "table":
          for (const row of item.rows) {
            row.forEach((cell, i) => {
              const x0 = item.colX[i] ?? 72;
              const right = item.align?.[i] === "right";
              const x = right ? x0 + 80 - font.widthOfTextAtSize(cell, 10) : x0;
              page.drawText(cell, { x, y, size: 10, font });
            });
            y -= 14;
          }
          y -= 10;
          break;
        case "gap":
          y -= item.height;
          break;
        case "columns":
          for (let i = 0; i < Math.max(item.left.length, item.right.length); i++) {
            const l = item.left[i];
            const r = item.right[i];
            if (l) page.drawText(l, { x: 72, y, size: 10, font });
            if (r) page.drawText(r, { x: 320, y, size: 10, font });
            y -= 13;
          }
          y -= 8;
          break;
      }
    }
    if (spec.footer) {
      page.drawText(spec.footer.replace("{n}", String(index + 1)), {
        x: 260,
        y: 30,
        size: 8,
        font,
      });
    }
  }
  return Buffer.from(await pdf.save());
}
