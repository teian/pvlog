import type { InverterChannel } from "@/features/systemManagement/hooks/useInverterMeasurements";
import { batteryReading } from "@/features/systemManagement/utils/inverterMeasurements";
import { describe, expect, it } from "vitest";

const channel = (channelKey: string, unit: string, value: number) =>
  ({
    channelKey,
    unit,
    scale: 0,
    buckets: [{ startEpochMillis: 0, value }],
  }) as unknown as InverterChannel;

describe("battery of a hybrid inverter", () => {
  const charge = channel("inv.1.battery.soc", "‰", 845);
  const power = channel("inv.1.battery.power", "W", -1200);

  it("shows the state of charge and the power", () => {
    expect(batteryReading([charge, power], "de")).toBe(
      "84,5\u00a0% · −1.200\u00a0W",
    );
  });

  it("shows only what was measured", () => {
    expect(batteryReading([charge], "en")).toBe("84.5%");
    expect(batteryReading([], "en")).toBe("—");
  });
});
