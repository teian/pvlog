import { useSession } from "@/features/auth";
import {
  useOrderedSystemIds,
  useSelectedSystem,
  useSystemOverviews,
  type SystemOverview,
} from "@/features/reporting";
import { localDate } from "@/shared/lib/format";

/** The system a report describes and what the session may do with it. */
export interface ReportPageContext {
  canManage: boolean;
  /** Overview of the selected system once it is loaded. */
  system: SystemOverview | undefined;
  systemId: string;
  systemIds: string[];
  selectSystem: (systemId: string) => void;
  /** Current local date of the selected system. */
  today: string;
}

/**
 * Resolves the system the report pages describe.
 *
 * @returns The selection shared by statistics, seasons and weather.
 */
export function useReportPage(): ReportPageContext {
  const session = useSession();
  const systemIds = useOrderedSystemIds(session.data?.systemIds ?? []);
  const { systemId, selectSystem } = useSelectedSystem(systemIds);
  const overviews = useSystemOverviews(systemIds);
  const system = overviews[systemIds.indexOf(systemId)]?.data;
  return {
    canManage: session.data?.permissions.includes("system_manage") ?? false,
    system,
    systemId,
    systemIds,
    selectSystem,
    today: localDate(Date.now(), system?.timezone ?? "UTC"),
  };
}
