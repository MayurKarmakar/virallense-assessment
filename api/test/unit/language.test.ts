import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { looksNonEnglish } from "../../src/modules/ingestion/language.ts";

const corpus = (f: string) => readFileSync(join(import.meta.dirname, "../corpus", f), "utf8");
const repeat = (s: string) => Array.from({ length: 20 }, () => s);

describe("non-English warning", () => {
  it("stays quiet for English documents, technical ones included", () => {
    expect(looksNonEnglish([corpus("rfc6585.txt")])).toBe(false);
    expect(looksNonEnglish([corpus("k8s-deployment.md")])).toBe(false);
  });

  it("flags Latin-script text in another language", () => {
    expect(
      looksNonEnglish(
        repeat(
          "Le fournisseur peut résilier le présent contrat moyennant un préavis écrit de trente jours. Les paiements sont dus dans les quinze jours suivant la réception de la facture.",
        ),
      ),
    ).toBe(true);
    expect(
      looksNonEnglish(
        repeat(
          "Der Auftragnehmer kann diesen Vertrag mit einer Frist von dreißig Tagen schriftlich kündigen. Zahlungen sind innerhalb von vierzehn Tagen nach Rechnungseingang fällig.",
        ),
      ),
    ).toBe(true);
  });

  it("flags text in a non-Latin script", () => {
    expect(
      looksNonEnglish(repeat("आपूर्तिकर्ता तीस दिनों की लिखित सूचना देकर इस अनुबंध को समाप्त कर सकता है।")),
    ).toBe(true);
  });

  it("says nothing about very short texts", () => {
    expect(looksNonEnglish(["Bonjour"])).toBe(false);
  });
});
