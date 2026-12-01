export type SupplierAnswer = { questionKey: string; weight: number; result: "pass" | "partial" | "fail" | "not_applicable" };
export function scoreSupplierAssurance(answers: SupplierAnswer[]) {
  if (!answers.length) throw new Error("At least one supplier assurance answer is required");
  const keys = new Set(answers.map(answer => answer.questionKey));
  if (keys.size !== answers.length) throw new Error("Supplier assurance question keys must be unique");
  if (answers.some(answer => !answer.questionKey.trim() || !Number.isFinite(answer.weight) || answer.weight <= 0 || answer.weight > 10)) throw new Error("Question weights must be between 0 and 10");
  const applicable = answers.filter(answer => answer.result !== "not_applicable");
  if (!applicable.length) throw new Error("At least one assurance question must be applicable");
  const maximum = applicable.reduce((sum, answer) => sum + answer.weight, 0);
  const earned = applicable.reduce((sum, answer) => sum + answer.weight * (answer.result === "pass" ? 1 : answer.result === "partial" ? 0.5 : 0), 0);
  const score = Math.round((earned / maximum) * 100);
  const failed = applicable.filter(answer => answer.result === "fail").length;
  const band = score >= 85 && failed === 0 ? "low" as const : score >= 65 ? "moderate" as const : score >= 40 ? "high" as const : "critical" as const;
  return { score, band, applicableCount: applicable.length, passedCount: applicable.filter(a => a.result === "pass").length, partialCount: applicable.filter(a => a.result === "partial").length, failedCount: failed, notApplicableCount: answers.length - applicable.length };
}
export type AuditCheck = { key: string; result: "pass" | "fail" | "not_checked"; evidenceReference?: string };
export function validateAuditChecklist(checks: AuditCheck[]) {
  if (!checks.length) throw new Error("An internal audit requires checklist items");
  if (new Set(checks.map(check => check.key)).size !== checks.length) throw new Error("Audit checklist keys must be unique");
  if (checks.some(check => !check.key.trim())) throw new Error("Audit checklist keys are required");
  if (checks.some(check => check.result === "fail" && !check.evidenceReference?.trim())) throw new Error("Failed checklist items require an evidence reference");
  if (checks.some(check => check.result === "not_checked")) throw new Error("Every checklist item must be checked before audit completion");
  return { checkedCount: checks.length, passedCount: checks.filter(c => c.result === "pass").length, findingCount: checks.filter(c => c.result === "fail").length };
}
