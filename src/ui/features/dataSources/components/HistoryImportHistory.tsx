import type { HistoryImport } from "@/entities/dataSource";
import { formatInstant } from "@/shared/lib/format";
import { useTranslation } from "react-i18next";

/** Lists the imports committed earlier. @param props - Committed imports, newest first, and the timezone of the system. @returns The list, or nothing when there are none. */
export function HistoryImportHistory({
  imports,
  timezone,
}: {
  imports: HistoryImport[];
  timezone: string | undefined;
}) {
  const { t, i18n } = useTranslation();
  if (imports.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-sm">
      <p className="font-medium">{t("dataSources.import.earlier")}</p>
      <ul className="flex flex-col gap-1 text-muted-foreground">
        {imports.map((item) => (
          <li key={item.id}>
            {t("dataSources.import.earlierItem", {
              file: item.fileName,
              at: formatInstant(
                item.committedAtEpochMillis ?? item.createdAtEpochMillis,
                i18n.language,
                timezone,
              ),
              stored: item.result?.stored ?? 0,
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}
