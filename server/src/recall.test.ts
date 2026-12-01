import { describe, expect, it } from "vitest";
import { canTransitionRecall, resolveRecallScope, scoreNonconformanceRisk } from "./recall.js";

describe("recall genealogy scope", () => {
  it("includes all upstream and downstream connected lots without duplicates", () => {
    expect(resolveRecallScope([
      { inputLotId: "raw", outputLotId: "mix" },
      { inputLotId: "mix", outputLotId: "batch-a" },
      { inputLotId: "mix", outputLotId: "batch-b" }
    ], "batch-a")).toEqual(["batch-a", "batch-b", "mix", "raw"]);
  });
  it("handles an isolated lot", () => {
    expect(resolveRecallScope([], "lot-x")).toEqual(["lot-x"]);
  });
});

describe("nonconformance risk scoring", () => {
  it("is deterministic and escalates unresolved overdue critical issues", () => {
    expect(scoreNonconformanceRisk({ severity: "critical", status: "open", dueAt: new Date("2020-01-01"), now: new Date("2021-01-01") })).toEqual({ score: 100, band: "critical" });
    expect(scoreNonconformanceRisk({ severity: "low", status: "resolved" })).toEqual({ score: 20, band: "low" });
  });
});

describe("recall lifecycle", () => {
  it("requires assessment and approval before activation", () => {
    expect(canTransitionRecall("draft", "assessing")).toBe(true);
    expect(canTransitionRecall("draft", "active")).toBe(false);
    expect(canTransitionRecall("assessing", "approved")).toBe(true);
    expect(canTransitionRecall("approved", "active")).toBe(true);
    expect(canTransitionRecall("active", "closed")).toBe(true);
    expect(canTransitionRecall("closed", "active")).toBe(false);
  });
});
