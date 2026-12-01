export type ControlType = "temperature" | "ph" | "time" | "visual";
export type ControlPoint = { key: string; controlType: ControlType; minValue?: number; maxValue?: number };
export type ControlObservation = { ccpKey: string; value?: number; response?: "compliant" | "non_compliant" | "not_applicable" };
export function evaluateControlPoint(point: ControlPoint, observation: ControlObservation) {
  if (observation.response === "not_applicable") return "not_applicable" as const;
  if (point.controlType === "visual") {
    if (!observation.response || observation.response === "not_applicable") throw new Error("Visual controls require an explicit observation");
    return observation.response;
  }
  if (observation.value === undefined || !Number.isFinite(observation.value)) throw new Error("A numeric measurement is required for this control point");
  if (point.minValue !== undefined && observation.value < point.minValue) return "non_compliant" as const;
  if (point.maxValue !== undefined && observation.value > point.maxValue) return "non_compliant" as const;
  return "compliant" as const;
}
export function evaluateInspection(points: ControlPoint[], observations: ControlObservation[]) {
  if (!points.length || observations.length !== points.length) throw new Error("Every critical control point must have exactly one observation");
  const keys = new Set(points.map(point => point.key));
  if (keys.size !== points.length || new Set(observations.map(item => item.ccpKey)).size !== observations.length) throw new Error("Control point keys must be unique");
  if (observations.some(item => !keys.has(item.ccpKey))) throw new Error("An observation references an unknown control point");
  const answers = points.map(point => {
    const observation = observations.find(item => item.ccpKey === point.key)!;
    return { ccpKey: point.key, result: evaluateControlPoint(point, observation), value: observation.value };
  });
  const applicable = answers.filter(answer => answer.result !== "not_applicable");
  if (!applicable.length) throw new Error("At least one control point must be applicable");
  const failed = answers.filter(answer => answer.result === "non_compliant");
  const criticalKeys = new Set(points.filter(point => (point as ControlPoint & { critical?: boolean }).critical).map(point => point.key));
  const criticalFailures = failed.filter(answer => criticalKeys.has(answer.ccpKey)).length;
  return { answers, applicableCount: applicable.length, failedCount: failed.length, criticalFailures, compliancePercent: Math.round(((applicable.length - failed.length) / applicable.length) * 100) };
}
export type LotEdge = { inputLotId: string; outputLotId: string };
export function wouldCreateLotCycle(edges: LotEdge[], inputLotId: string, outputLotId: string) {
  if (inputLotId === outputLotId) return true;
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) adjacency.set(edge.inputLotId, [...(adjacency.get(edge.inputLotId) ?? []), edge.outputLotId]);
  const stack = [outputLotId];
  const visited = new Set<string>();
  while (stack.length) {
    const current = stack.pop()!;
    if (current === inputLotId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    stack.push(...(adjacency.get(current) ?? []));
  }
  return false;
}
export const lotTransitions: Record<string, string[]> = {
  quarantined: ["released", "on_hold", "recalled"],
  released: ["on_hold", "recalled", "consumed"],
  on_hold: ["released", "recalled"],
  recalled: [],
  consumed: []
};
export const canTransitionLot = (from: string, to: string) => lotTransitions[from]?.includes(to) ?? false;
