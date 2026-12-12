import { describe, expect, it } from "vitest";
import { stageSteps } from "@/lib/stages";

describe("stageSteps", () => {
  it("starts with one active step", () => {
    expect(stageSteps("starting", undefined)).toEqual([
      { key: "starting", label: "Question sent", description: undefined, status: "active" },
    ]);
  });

  it("lists only the steps reached, with earlier ones complete", () => {
    const steps = stageSteps("reranking", 3);
    expect(steps.map((s) => [s.key, s.status])).toEqual([
      ["starting", "complete"],
      ["rewriting", "complete"],
      ["searching", "complete"],
      ["reranking", "active"],
    ]);
    expect(steps.find((s) => s.key === "searching")?.description).toBe("3 documents");
  });
});
