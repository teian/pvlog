/** Alert rules that can be created with a single threshold. */
export const RULE_KINDS = [
  "idle",
  "generation_below",
  "consumption_above",
  "net_power_above",
  "performance_below",
  "battery_below",
] as const;

/** Kind of an alert rule with a single threshold. */
export type RuleKind = (typeof RULE_KINDS)[number];

/**
 * Builds the condition the API expects for a kind of rule.
 *
 * @param kind - Kind of the rule.
 * @param threshold - Seconds, watts or percent, depending on the kind.
 * @returns The condition with the member that belongs to the kind.
 */
export function alertCondition(
  kind: RuleKind,
  threshold: number,
): Record<string, number> {
  switch (kind) {
    case "idle":
      return { afterSeconds: threshold };
    case "generation_below":
    case "consumption_above":
    case "net_power_above":
      return { thresholdWatts: threshold };
    case "performance_below":
    case "battery_below":
      return { percentage: threshold };
  }
}
