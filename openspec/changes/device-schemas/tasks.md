# Tasks

## 1. Domain, bundled schemas and validation

- [x] 1.1 Add typed device-schema domain models (schema, kind, source, mapping, status label, attributes) with identity normalization and validation rules.
- [x] 1.2 Add the bundled `device-schemas-v1.json` asset with inverter schemas for every bundled inverter catalog entry plus meter, battery and PV-module schemas, and validate it with a JSON schema and the catalog validation script.
- [x] 1.3 Implement the application schema registry: parse bundled schemas, paginate/search/filter, find by identifier, match devices with alias/model/override precedence, and match/translate channel key patterns.

## 2. Storage and API

- [x] 2.1 Add additive SQLite system and PostgreSQL migrations for user-defined `device_schemas` and implement the SQLite and PostgreSQL `DeviceSchemaRepository` adapters.
- [x] 2.2 Add authenticated device-schema list/detail/upsert/delete endpoints with validation, authorization and RFC 9457 errors.
- [x] 2.3 Implement the runtime schema service merging bundled and user schemas, wiring the API into the server and wiring schema matching into ingestion and telemetry.

## 3. Automatic assignment

- [x] 3.1 Extend ingestion channel registration with schema key mapping, typing/display names and derived normalized state.
- [x] 3.2 Generalize automatic channel assignment to matched schemas and inverter, meter, battery and sensor devices, preserving owner overrides and leaving unmapped channels unassigned.

## 4. Web application

- [x] 4.1 Add the device-schema settings section with filters, detail view (attributes, mappings, status labels), create/override editor and delete action.
- [x] 4.2 Add localized German and English strings and UI tests covering list, detail, create/update and deletion of an override.

## 5. Contracts, documentation and verification

- [x] 5.1 Document the endpoints and component schemas in OpenAPI, update the generated fixture, route coverage and release checksums.
- [x] 5.2 Add the device-schema guide and link it from the documentation index and ingestion guide.
- [x] 5.3 Run and pass `cargo check`, Rust tests, `bun run test`, `bun run typecheck`, `bun run lint`, `bun run openapi:lint`, `bun run openapi:compare`, `bun run openapi:routes`, `bun run catalog:validate`, `bun run test:docs` and `bun run test:release-artifacts`.
