import { DATA_STATES } from "@/entities/system";
import type {
  SystemsQuery,
  SystemSort,
} from "@/features/reporting/utils/systemsList";
import { Input, SelectInput } from "@/shared/components";
import { useTranslation } from "react-i18next";

/**
 * Searches, filters and sorts the systems list.
 *
 * @param props - Component properties.
 * @param props.onChange - Receives the changed query.
 * @param props.query - Current search, filter and order.
 * @returns The controls for the panel header.
 */
export function SystemsToolbar({
  onChange,
  query,
}: {
  onChange: (query: SystemsQuery) => void;
  query: SystemsQuery;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Input
        aria-label={t("reporting.systems.search")}
        className="h-8 w-48"
        onChange={(event) => {
          onChange({ ...query, search: event.target.value });
        }}
        placeholder={t("reporting.systems.search")}
        type="search"
        value={query.search}
      />
      <SelectInput
        aria-label={t("reporting.systems.filter")}
        className="h-8 w-auto"
        onChange={(event) => {
          onChange({
            ...query,
            status: event.target.value as SystemsQuery["status"],
          });
        }}
        value={query.status}
      >
        <option value="all">{t("reporting.systems.allStatuses")}</option>
        {DATA_STATES.map((status) => (
          <option key={status} value={status}>
            {t(`system.dataState.${status}`)}
          </option>
        ))}
        <option value="archived">{t("reporting.lifecycle.archived")}</option>
      </SelectInput>
      <SelectInput
        aria-label={t("reporting.systems.sort")}
        className="h-8 w-auto"
        onChange={(event) => {
          onChange({ ...query, sort: event.target.value as SystemSort });
        }}
        value={query.sort}
      >
        <option value="name">{t("reporting.systems.sortBy.name")}</option>
        <option value="capacity">
          {t("reporting.systems.sortBy.capacity")}
        </option>
        <option value="status">{t("reporting.systems.sortBy.status")}</option>
      </SelectInput>
    </>
  );
}
