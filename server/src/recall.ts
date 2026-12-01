export type GenealogyEdge = { inputLotId: string; outputLotId: string };

export function resolveRecallScope(edges: GenealogyEdge[], initiatingLotId: string): string[] {
  const adjacency = new Map<string, Set<string>>();
  for (const edge of edges) {
    const from = edge.inputLotId;
    const to = edge.outputLotId;
    if (!adjacency.has(from)) adjacency.set(from, new Set());
    if (!adjacency.has(to)) adjacency.set(to, new Set());
    adjacency.get(from)!.add(to);
    adjacency.get(to)!.add(from);
  }
  const visited = new Set<string>([initiatingLotId]);
  const queue = [initiatingLotId];
  while (queue.length) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return [...visited].sort();
}

export type NonconformanceRiskInput = { severity: "low" | "high" | "critical"; status: "open" | "contained" | "resolved"; dueAt?: Date; now?: Date };
export function scoreNonconformanceRisk(input: NonconformanceRiskInput) {
  const severity = input.severity === "critical" ? 70 : input.severity === "high" ? 45 : 20;
  const unresolved = input.status === "open" ? 20 : input.status === "contained" ? 10 : 0;
  const overdue = input.status !== "resolved" && !!input.dueAt && input.dueAt.getTime() < (input.now ?? new Date()).getTime() ? 10 : 0;
  const score = Math.min(100, severity + unresolved + overdue);
  return { score, band: score >= 80 ? "critical" as const : score >= 55 ? "high" as const : score >= 30 ? "moderate" as const : "low" as const };
}

export const recallTransitions: Record<string, string[]> = {
  draft: ["assessing", "withdrawn"],
  assessing: ["approved", "withdrawn"],
  approved: ["active", "withdrawn"],
  active: ["closed"],
  closed: [],
  withdrawn: []
};
export const canTransitionRecall = (from: string, to: string) => recallTransitions[from]?.includes(to) ?? false;
