import de from "@/shared/lib/i18n/locales/de.json";
import en from "@/shared/lib/i18n/locales/en.json";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const NAME = String.raw`"([a-z_]+(?:\.[a-z_]+)+)"`;

/**
 * Calls that write an audit entry, with the action as a string literal: the
 * authorization of a request and the record of a completed change. Lifecycle
 * changes hand their action to `persist` or `transition` first, and the
 * forecast settings pick theirs from the kind of access.
 */
const RECORDING_CALLS = [
  new RegExp(String.raw`\b(?:authorize\w*|admin)\([^;{]*?${NAME}`, "gu"),
  new RegExp(String.raw`\.(?:audit|persist|transition)\([^;{]*?${NAME}`, "gu"),
  /"(forecast\.settings\.[a-z_]+)"/gu,
];

/** Lists the actions the backend crates record. */
function recordedActions(): string[] {
  const actions = new Set<string>();
  for (const crate of ["api", "application", "pvlog"]) {
    const directory = join("src/crates", crate, "src");
    for (const file of readdirSync(directory)) {
      if (!file.endsWith(".rs")) continue;
      const source = readFileSync(join(directory, file), "utf8");
      for (const call of RECORDING_CALLS)
        for (const match of source.matchAll(call)) actions.add(match[1] ?? "");
    }
  }
  return [...actions].toSorted();
}

describe("audit action names", () => {
  const actions = recordedActions();

  it("finds the actions of requests and of completed changes", () => {
    expect(actions).toEqual(
      expect.arrayContaining([
        "administration.backup.run",
        "alert.create",
        "forecast.settings.update",
        "system.archived",
        "system.data_source.created",
        "user.invite",
      ]),
    );
    expect(actions.length).toBeGreaterThan(100);
  });

  it.each([
    ["German", de.administration.audit.actions],
    ["English", en.administration.audit.actions],
  ])("names every recorded action in %s", (_language, names) => {
    expect(
      actions.filter((action) => !(action.replaceAll(".", "_") in names)),
    ).toEqual([]);
  });
});
