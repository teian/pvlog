import { useCallback } from "react";
import { useSearchParams } from "react-router";

/** Search parameter that carries the reporting period. */
const PERIOD_SEARCH_PARAMETER = "period";

/** One calendar year or all of them. */
export type ReportPeriod = number | "all";

/**
 * Resolves the reporting period from the URL.
 *
 * It lives beside the system selection, so that a view stays shareable. A year
 * the system has no values for falls back to the default of the page.
 *
 * @param years - Calendar years the system has values for.
 * @param fallback - Period shown without a valid selection.
 * @returns The effective period and a setter for it.
 */
export function useSelectedPeriod(
  years: number[],
  fallback: ReportPeriod,
): {
  period: ReportPeriod;
  selectPeriod: (period: ReportPeriod) => void;
} {
  const [searchParameters, setSearchParameters] = useSearchParams();
  const requested = searchParameters.get(PERIOD_SEARCH_PARAMETER);
  const year = Number(requested);
  const period =
    requested === "all" ? "all" : years.includes(year) ? year : fallback;
  const selectPeriod = useCallback(
    (next: ReportPeriod) => {
      setSearchParameters(
        (current) => {
          const parameters = new URLSearchParams(current);
          parameters.set(PERIOD_SEARCH_PARAMETER, String(next));
          return parameters;
        },
        { replace: true },
      );
    },
    [setSearchParameters],
  );
  return { period, selectPeriod };
}
