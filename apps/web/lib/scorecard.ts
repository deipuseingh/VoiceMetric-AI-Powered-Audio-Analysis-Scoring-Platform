export type ScorecardCriterion = {
  name: string;
  weight: number;
};

export const defaultCriteria: ScorecardCriterion[] = [
  { name: "Clarity", weight: 30 },
  { name: "Relevance", weight: 30 },
  { name: "Professionalism", weight: 20 },
  { name: "Conciseness", weight: 20 },
];

export function normalizeCriteria(input: unknown): ScorecardCriterion[] {
  if (!Array.isArray(input)) return defaultCriteria;

  const criteria = input
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const value = item as Record<string, unknown>;
      const name = String(value.name ?? "").trim();
      const weight = Number(value.weight);
      if (!name || !Number.isFinite(weight) || weight <= 0) return null;
      return { name, weight };
    })
    .filter(Boolean) as ScorecardCriterion[];

  return criteria.length ? criteria : defaultCriteria;
}
