import type { ResolutionParam } from "@/features/charts/api/chartsApi";
import { CategoryChart } from "@/features/charts/components/CategoryChart";
import {
  CHART_CATEGORIES,
  type ChartCategoryKey,
} from "@/features/charts/utils/chartCategories";
import {
  Card,
  Button,
  Input,
  ToggleGroup,
  ToggleGroupItem,
  ViewerPanel,
} from "@/shared/components";
import { RANGE_PRESETS, type RangePresetKey } from "@/shared/lib";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

const MAXIMUM_POINTS = 720;
const DEFAULT_CATEGORIES: ChartCategoryKey[] = ["generation", "consumption"];

const RESOLUTIONS: ResolutionParam[] = [
  "auto",
  "raw",
  "15m",
  "hour",
  "day",
  "month",
  "year",
];

/** Historical charts panel properties. */
export interface HistoricalChartsProps {
  /** System whose telemetry is charted. */ systemId: string;
  /** IANA timezone of the system. */ timezone: string;
}

/** Renders range/resolution/category controls and one redesigned panel per active category. @param props - Target system. @returns The historical charts panel. */
export function HistoricalCharts({
  systemId,
  timezone,
}: HistoricalChartsProps) {
  const { t, i18n } = useTranslation();
  const [rangeKey, setRangeKey] = useState<RangePresetKey>("day");
  const [endOffsetMillis, setEndOffsetMillis] = useState(0);
  const [resolution, setResolution] = useState<ResolutionParam>("auto");
  const [activeCategories, setActiveCategories] =
    useState<ChartCategoryKey[]>(DEFAULT_CATEGORIES);
  const preset =
    RANGE_PRESETS.find((candidate) => candidate.key === rangeKey) ??
    RANGE_PRESETS[0];
  const visibleCategories = CHART_CATEGORIES.filter((category) =>
    activeCategories.includes(category.key),
  );

  return (
    <div className="flex flex-col gap-4">
      <ViewerPanel flush>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
          <ToggleGroup
            aria-label={t("charts.rangeLabel")}
            className="flex max-w-full flex-wrap rounded-md bg-muted p-0.5"
            onValueChange={(value: string) => {
              if (value) {
                setRangeKey(value as RangePresetKey);
                setEndOffsetMillis(0);
              }
            }}
            type="single"
            value={rangeKey}
          >
            {RANGE_PRESETS.map((candidate) => (
              <ToggleGroupItem key={candidate.key} value={candidate.key}>
                {t(`charts.range.${candidate.key}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            aria-label={t("charts.resolutionLabel")}
            className="flex max-w-full flex-wrap rounded-md bg-muted p-0.5"
            onValueChange={(value: string) => {
              if (value) setResolution(value as ResolutionParam);
            }}
            type="single"
            value={resolution}
          >
            {RESOLUTIONS.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {t(`charts.resolution.${value}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("fleet.previous")}
              onClick={() =>
                setEndOffsetMillis((offset) => offset + preset.durationMillis)
              }
            >
              <ChevronLeftIcon />
            </Button>
            <strong className="text-sm">
              {new Intl.DateTimeFormat(i18n.language, {
                dateStyle: "medium",
                timeZone: timezone,
              }).formatRange(
                new Date(Date.now() - endOffsetMillis - preset.durationMillis),
                new Date(Date.now() - endOffsetMillis),
              )}
            </strong>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={t("fleet.next")}
              disabled={!endOffsetMillis}
              onClick={() =>
                setEndOffsetMillis((offset) =>
                  Math.max(0, offset - preset.durationMillis),
                )
              }
            >
              <ChevronRightIcon />
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs">
            {t("fleet.date")}
            <Input
              type="date"
              className="w-auto"
              value={new Date(Date.now() - endOffsetMillis)
                .toISOString()
                .slice(0, 10)}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(event) => {
                if (event.target.value)
                  setEndOffsetMillis(
                    Math.max(
                      0,
                      Date.now() -
                        new Date(`${event.target.value}T23:59:59`).getTime(),
                    ),
                  );
              }}
            />
          </label>
        </div>
        <div className="px-4 py-3 sm:px-5">
          <ToggleGroup
            aria-label={t("charts.categoriesLabel")}
            className="flex flex-wrap"
            onValueChange={(value: string[]) => {
              setActiveCategories(value as ChartCategoryKey[]);
            }}
            spacing={2}
            type="multiple"
            value={activeCategories}
            variant="outline"
          >
            {CHART_CATEGORIES.map((category) => (
              <ToggleGroupItem key={category.key} value={category.key}>
                {t(`charts.category.${category.key}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </ViewerPanel>
      {visibleCategories.length === 0 ? (
        <Card className="p-6 text-center text-sm text-muted-foreground">
          {t("charts.noCategories")}
        </Card>
      ) : (
        <div className="grid gap-5">
          {visibleCategories.map((category) => (
            <CategoryChart
              category={category}
              durationMillis={preset.durationMillis}
              endOffsetMillis={endOffsetMillis}
              key={category.key}
              maximumPoints={MAXIMUM_POINTS}
              resolution={resolution}
              systemId={systemId}
              timezone={timezone}
            />
          ))}
        </div>
      )}
    </div>
  );
}
