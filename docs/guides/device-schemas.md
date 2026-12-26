# Device schemas

A device schema describes one equipment model: its manufacturer and model
identity, kind-specific technical defaults and the channel mappings that tell
PVLog how a source's measurements become canonical device channels. PVLog ships
schemas for common inverter, meter, battery and PV-module models, and a system
owner can define or override schemas for their own models.

## Schema kinds and attributes

| Kind           | Matches device kind    | Technical defaults                                                                |
| -------------- | ---------------------- | --------------------------------------------------------------------------------- |
| `inverter`     | `inverter`             | rated power in watts, phase count, MPPT count                                     |
| `meter`        | `meter`                | phase count, default meter role (`grid`, `consumption`, `production`, `submeter`) |
| `battery`      | `battery`              | energy capacity in watt-hours, nominal voltage in millivolts                      |
| `sensor`       | `sensor`               | none                                                                              |
| `solar_module` | none (equipment model) | peak power in watts, efficiency in basis points                                   |

Bundled schemas have `source: system` and a revision string from the release
asset. User schemas have `source: user` and an integer version that increases
on every save.

## Channel mappings

Each mapping describes one measurement:

```json
{
  "sourceKey": "inv.{serial}.x.pac",
  "targetKey": "inv.{serial}.ac.power",
  "displayName": "AC power",
  "dataType": "integer",
  "unit": "W",
  "scale": 0,
  "aggregation": "mean",
  "targetKind": "inverter",
  "statusLabels": []
}
```

- `sourceKey` is the key the source delivers. It may use `{serial}`, `{phase}`
  and `{tracker}` placeholders. Canonical sources use the same pattern as the
  target key; a generic uploader can map its own `extra` keys such as
  `inv.{serial}.x.pac`.
- `targetKey` is a canonical key of the device key scheme. Its data type, unit,
  scale, aggregation and target kind must match the scheme definition.
- `displayName` names a newly registered channel unless the owner renames it.
- `statusLabels` maps numeric status codes on a `unit: code` mapping to display
  labels and optional normalized operating states (`off`, `sleeping`,
  `starting`, `running`, `limited`, `standby`, `fault`, `test`, `unknown`).

Solar-module schemas declare technical defaults but no channel mappings.

## Matching and automatic assignment

A reported device is matched by kind, manufacturer when both sides state one,
and model or one of `modelAliases`. Exact model matches rank above contained
matches, and a user schema overrides a system schema with the same identifier.

During ingestion, a matching schema:

1. stores each mapped source key under its canonical target key with the
   mapping's typing and display name;
2. derives the normalized state channel from a mapped status code when the
   source did not send a state value;
3. binds pristine (`version = 1`, active, unassigned) channels declared by the
   schema to the device or its trackers, creating equipment from an open
   discovery proposal when needed.

Channels that the schema does not declare stay unassigned for manual binding.
Owner decisions are never overwritten: a channel that was bound, renamed or
retired by a user is left untouched. Saving a schema also applies it to
pristine unassigned channels already stored for matching devices.

## API

All endpoints require an authenticated session or an API credential and a
system read/write scope:

| Method   | Path                                                     | Purpose                                                                                |
| -------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET`    | `/api/v1/systems/{system_id}/device-schemas`             | List bundled and user schemas; filter by `kind`, `source`, `manufacturer` and `search` |
| `GET`    | `/api/v1/systems/{system_id}/device-schemas/{schema_id}` | Read one schema                                                                        |
| `PUT`    | `/api/v1/systems/{system_id}/device-schemas/{schema_id}` | Create or replace a user schema (or override a system schema)                          |
| `DELETE` | `/api/v1/systems/{system_id}/device-schemas/{schema_id}` | Delete a user schema and restore an overridden system schema                           |

Invalid identifiers, identities, attributes, mappings or status labels are
rejected with `422 Unprocessable Entity` and a problem detail naming the first
invalid member.
