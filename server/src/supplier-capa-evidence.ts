export const supplierEvidenceCategories = [
  "corrective_action_plan",
  "root_cause_analysis",
  "implementation_record",
  "training_record",
  "effectiveness_check",
  "inspection_record",
  "laboratory_report",
  "other"
] as const;
export type SupplierEvidenceCategory = typeof supplierEvidenceCategories[number];
export type SupplierEvidenceDecision = "pending" | "accepted" | "rejected" | "more_info";
export function isSecureEvidenceReference(value: string): boolean {
  return /^(vault|s3|gs):\/\/[A-Za-z0-9._/-]{1,480}$/.test(value) && !value.includes("..");
}
export function isIndependentEvidenceReviewer(input: {
  submitterId: string; requesterId: string; ownerId: string; reviewerId: string;
}): boolean {
  return input.reviewerId !== input.submitterId &&
    input.reviewerId !== input.requesterId &&
    input.reviewerId !== input.ownerId;
}
export function isEvidenceCoverageComplete(required: string[], current: Array<{category:string;decision:SupplierEvidenceDecision}>): boolean {
  if (required.length === 0) return false;
  const accepted = new Set(current.filter(item => item.decision === "accepted").map(item => item.category));
  return required.every(category => accepted.has(category));
}
export function nextEvidenceVersion(versions: number[]): number {
  return versions.reduce((maximum, value) => Math.max(maximum, value), 0) + 1;
}
