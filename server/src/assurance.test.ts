import { describe, expect, it } from "vitest";
import { scoreSupplierAssurance, validateAuditChecklist } from "./assurance.js";
describe("supplier assurance scoring", () => {
 it("calculates weighted deterministic scores and risk bands", () => {
  expect(scoreSupplierAssurance([{questionKey:"food-safety",weight:5,result:"pass"},{questionKey:"traceability",weight:5,result:"partial"},{questionKey:"allergen",weight:5,result:"fail"}])).toMatchObject({score:50,band:"high",failedCount:1,passedCount:1});
 });
 it("excludes not-applicable questions and rejects invalid submissions", () => {
  expect(scoreSupplierAssurance([{questionKey:"a",weight:5,result:"pass"},{questionKey:"b",weight:5,result:"not_applicable"}])).toMatchObject({score:100,notApplicableCount:1});
  expect(() => scoreSupplierAssurance([])).toThrow();
  expect(() => scoreSupplierAssurance([{questionKey:"a",weight:2,result:"pass"},{questionKey:"a",weight:3,result:"fail"}])).toThrow();
  expect(() => scoreSupplierAssurance([{questionKey:"a",weight:0,result:"pass"}])).toThrow();
 });
});
describe("internal audit checklist", () => {
 it("requires all checks and evidence for failed controls", () => {
  expect(validateAuditChecklist([{key:"haccp",result:"pass"},{key:"training",result:"fail",evidenceReference:"vault://evidence/1"}])).toMatchObject({checkedCount:2,findingCount:1});
  expect(() => validateAuditChecklist([{key:"training",result:"fail"}])).toThrow();
  expect(() => validateAuditChecklist([{key:"haccp",result:"not_checked"}])).toThrow();
  expect(() => validateAuditChecklist([{key:"a",result:"pass"},{key:"a",result:"pass"}])).toThrow();
 });
});
