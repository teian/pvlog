# Tasks

## 1. Contract, fixtures and documentation

- [x] 1.1 Extend `openapi/pvlog-v1.yaml` with the additive optional generic members for device kinds (`inverter`, `meter`, `battery`, `sensor`), identity (`manufacturer`, rating, meter role, battery capacity), meter and battery device values, tracker lifetime energy/temperature/state, normalized state with raw status code/text and per-device grid/consumption energy; verify `bun run openapi:lint` passes and existing members remain unchanged.
- [x] 1.2 Add `tests/fixtures/ingest/generic-device-kinds-v1.request.json` covering all four device kinds, a grid and consumption meter, standalone batteries, sparse trackers with extended values, normalized state and optional string data; verify `bun run openapi:lint` and the new contract test accept it on SQLite and PostgreSQL.
- [x] 1.3 Copy `openapi/pvlog-v1.yaml` to `tests/fixtures/openapi/pvlog-v1.generated.yaml`, update its SHA-256 in `release/checksums.txt`, and verify `bun run openapi:compare`, `bun run openapi:routes` and `bun run test:release-artifacts` pass.
- [x] 1.4 Document generic device kinds, meter/battery values, status state/label scoping and optional string configuration in `docs/guides/ingestion-api.md` and the existing `docs/guides/smalog-export.md` notes; verify `bun run test:docs` passes and the smalog fixture mapping is unchanged.

## 2. Ingestion wire types, validation and status handling

- [x] 2.1 Extend the ingestion request/device/measurement structs and parsers for optional `manufacturer`, rating/role/kind metadata and kind-specific meter/battery/tracker/status members while keeping schema version 1 and existing member names; verify `cargo check` has zero warnings and deserialization tests cover the generic fixture plus the existing smalog fixture.
- [x] 2.2 Validate generic device values: closed device-kind enum, closed meter roles, normalized state enum, tracker number bounds, duplicate tracker/device rejection, SOC/SOH and capacity bounds; verify item-rejection tests cover every invalid case and no invalid item is stored.
- [x] 2.3 Implement device-kind-aware system derivation (generation from inverters, grid/consumption from matching meter roles with inverter fallback, battery mean across standalone and attached batteries, explicit system override, missing stays missing, no interval energy across resets/reporting-device changes); verify unit and integration tests cover meter+inverter precedence, consumption meter, two batteries and missing values.
- [x] 2.4 Define the generic channel key scheme and typing for `meter.*`, `battery.*`, `inv.*.state` and extended `mppt.*` keys; verify channel-typing tests prove known keys get units/scale/aggregation and unknown keys still register from the supplied reading.
- [x] 2.5 Move status code label resolution from the global SMA table to source-profile/vendor definitions while preserving SMA/SBFspot/smalog labels and raw numeric codes; verify tests prove a Fronius code is not labelled with an SMA label, unknown codes display numerically, and smalog code 307 still shows its existing label.

## 3. Storage and migrations

- [x] 3.1 Add additive SQLite and PostgreSQL migrations for `reported_devices` manufacturer/rating/role metadata, equipment meter role and battery capacity, tracker records, nullable tracker references on strings, extended channel target kinds and profile-scoped status label metadata; verify `cargo test` schema tests pass with `TEST_POSTGRES_URL` set and the PostgreSQL schema test runs with `-- --test-threads=1`.
- [x] 3.2 Extend storage repositories and read models to persist and return device-kind metadata, meter/battery/tracker values, normalized state and optional string fields without changing existing smalog/SBFspot fixture readbacks; verify SQLite and PostgreSQL repository tests pass for both fixtures.
- [x] 3.3 Backfill tracker records and channel bindings for existing tracker-bound strings (preserving string identifiers and historical rollups) and rebuild affected aggregates; verify the migration test on an old schema fixture keeps legacy values readable and `cargo test` passes for both database backends.

## 4. Equipment, strings, trackers and discovery

- [x] 4.1 Relax PV string domain/API validation so `panel_count` and `module_peak_power_watts` are independently optional, inverters may have zero strings, and capacity is derived only when both are present; verify API/application tests cover name-only, partial, complete and contradictory-total strings and report unknown capacity/forecast readiness correctly.
- [x] 4.2 Add tracker-to-string configuration with sparse tracker numbers, multiple parallel strings over one tracker, and tracker channel binding independent of string edits; verify tests cover tracker without string, two strings on MPPT 1, sparse trackers 1/3 and preserved channel bindings after string edits.
- [x] 4.3 Add first-class meter and battery equipment records with optional meter role and battery capacity, effective dates and identity fields; verify API/application tests create, update and read meters and batteries without creating inverters.
- [x] 4.4 Extend discovery proposals and adoption for inverter, meter and battery kinds and adopt inverters with tracker bindings without requiring strings, capacity or module data; verify discovery tests cover unknown inverter/meter/battery, adopted inverter without strings, sparse trackers, never-powered trackers and dismissal.
- [x] 4.5 Update system capacity calculation and forecast readiness for declared capacity plus incomplete strings and multi-string trackers; verify tests cover declared capacity with only incomplete strings, mixed complete/incomplete strings, and forecast missing-input reasons without blocking telemetry.

## 5. Web application

- [x] 5.1 Extend the equipment settings UI to list inverters, meters and batteries by kind, edit meter role/battery capacity, and configure optional string fields (modules, count, peak power, orientation, tilt, temperature coefficient, shading, effective dates) without requiring module count or power; verify component/integration tests cover saving partial strings, tracker without string and meter/battery edits.
- [x] 5.2 Add tracker-to-string and multiple parallel string configuration in the equipment UI and keep tracker measurements visible without a string; verify interaction tests cover MPPT with two strings and preserved tracker channel display after string changes.
- [x] 5.3 Update status and device displays to show normalized state, raw vendor code and profile-scoped labels for inverters, meters and batteries; verify UI tests cover Fronius-like status, smalog code 307 and unknown raw codes, and `bun run lint` plus `bun run typecheck` pass.
- [x] 5.4 Update German and English localization strings for generic device kinds, optional string fields, tracker bindings and status states; verify `bun run test` and `bun run lint` pass with no untranslated keys.

## 6. Integration verification

- [x] 6.1 Run the full backend check (`cargo check`, `cargo test` with SQLite and `TEST_POSTGRES_URL`, targeted Clippy doc lints) and verify zero warnings and all ingestion, storage, equipment and discovery tests pass.
- [x] 6.2 Run frontend and contract gates (`bun run test`, `bun run typecheck`, `bun run lint`, `bun run openapi:lint`, `bun run openapi:compare`, `bun run test:docs`, `bun run test:release-artifacts`) and verify all pass.
- [x] 6.3 Verify an end-to-end ingestion of `generic-device-kinds-v1.request.json` and the existing `smalog-schema-v1.request.json` stores and reads back every value on both SQLite and PostgreSQL.

## Workflow follow-up

- Archive the change after the implementation and project review requirements are satisfied.
- Verify the archived delta updates the main specs exactly as intended.
