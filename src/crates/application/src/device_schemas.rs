//! Bundled device schemas, schema validation and channel-key mapping.

use std::collections::{BTreeMap, BTreeSet};

use pvlog_domain::{
    CatalogRevision, DeviceSchema, DeviceSchemaId, DeviceSchemaKind, DeviceSchemaMapping,
    DeviceSchemaSource, DeviceSchemaViolation, OperatingState, normalize_device_identity,
    schema_match_score, validate_device_schema,
};
use serde::Deserialize;
use thiserror::Error;

use crate::channel_values::{
    ChannelReading, DecimalValue, DeviceChannelKind, DeviceChannelTarget, device_channel,
};
use crate::ingest::{IngestDeviceValues, device_channel_readings};

const BUNDLED_DEVICE_SCHEMAS: &str =
    include_str!("../../../../assets/equipment-catalog/device-schemas-v1.json");
const MAXIMUM_PAGE_SIZE: usize = 100;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeviceSchemaDocument {
    schema_version: u16,
    revision: CatalogRevision,
    schemas: Vec<BundledDeviceSchema>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BundledDeviceSchema {
    id: DeviceSchemaId,
    kind: DeviceSchemaKind,
    manufacturer: String,
    model: String,
    #[serde(default)]
    model_aliases: Vec<String>,
    revision: String,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    catalog_entry_id: Option<String>,
    #[serde(default)]
    attributes: pvlog_domain::DeviceSchemaAttributes,
    #[serde(default)]
    mappings: Vec<DeviceSchemaMapping>,
}

/// Failure parsing or validating the bundled device-schema document.
#[derive(Clone, Copy, Debug, Eq, Error, PartialEq)]
pub enum DeviceSchemaRegistryError {
    #[error("device schema document is invalid")]
    InvalidDocument,
    #[error("device schema version is not supported")]
    UnsupportedSchema,
}

/// Search, filter and pagination query for device schemas.
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct DeviceSchemaQuery {
    pub kind: Option<DeviceSchemaKind>,
    pub source: Option<DeviceSchemaSource>,
    pub search: Option<String>,
    pub manufacturer: Option<String>,
    pub offset: usize,
    pub limit: usize,
}

/// Deterministically ordered page of schemas with the bundled revision.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct DeviceSchemaPage<T> {
    pub revision: CatalogRevision,
    pub total: usize,
    pub offset: usize,
    pub limit: usize,
    pub items: Vec<T>,
}

/// Immutable bundled schemas shipped with the running release.
#[derive(Clone, Debug)]
pub struct DeviceSchemaRegistry {
    revision: CatalogRevision,
    schemas: BTreeMap<DeviceSchemaId, DeviceSchema>,
}

impl DeviceSchemaRegistry {
    /// Parses the schemas compiled into this release.
    ///
    /// # Errors
    /// Returns a safe error when the embedded document is malformed or invalid.
    pub fn bundled() -> Result<Self, DeviceSchemaRegistryError> {
        Self::parse(BUNDLED_DEVICE_SCHEMAS)
    }

    /// Parses and validates a device-schema document for tests and tooling.
    ///
    /// # Errors
    /// Returns a safe error when the document is malformed, unsupported or
    /// contains a schema that fails validation or breaks deterministic order.
    pub fn parse(document: &str) -> Result<Self, DeviceSchemaRegistryError> {
        let document: DeviceSchemaDocument = serde_json::from_str(document)
            .map_err(|_| DeviceSchemaRegistryError::InvalidDocument)?;
        if document.schema_version != 1 {
            return Err(DeviceSchemaRegistryError::UnsupportedSchema);
        }
        if document.revision.0.trim().is_empty() {
            return Err(DeviceSchemaRegistryError::InvalidDocument);
        }
        let mut schemas = BTreeMap::new();
        let mut previous: Option<String> = None;
        for entry in document.schemas {
            if previous
                .as_deref()
                .is_some_and(|value| value >= entry.id.0.as_str())
            {
                return Err(DeviceSchemaRegistryError::InvalidDocument);
            }
            previous = Some(entry.id.0.clone());
            if entry.revision != document.revision.0 {
                return Err(DeviceSchemaRegistryError::InvalidDocument);
            }
            let schema = DeviceSchema {
                id: entry.id,
                kind: entry.kind,
                manufacturer: entry.manufacturer,
                model: entry.model,
                model_aliases: entry.model_aliases,
                revision: entry.revision,
                source: DeviceSchemaSource::System,
                description: entry.description,
                catalog_entry_id: entry.catalog_entry_id,
                attributes: entry.attributes,
                mappings: entry.mappings,
                created_at_epoch_millis: None,
                updated_at_epoch_millis: None,
                version: 1,
            };
            validate_device_schema_with_scheme(&schema)
                .map_err(|_| DeviceSchemaRegistryError::InvalidDocument)?;
            if schemas.insert(schema.id.clone(), schema).is_some() {
                return Err(DeviceSchemaRegistryError::InvalidDocument);
            }
        }
        Ok(Self {
            revision: document.revision,
            schemas,
        })
    }

    /// Revision of the bundled device-schema document.
    #[must_use]
    pub fn revision(&self) -> &CatalogRevision {
        &self.revision
    }

    /// Reads one bundled schema by identifier.
    #[must_use]
    pub fn get(&self, id: &DeviceSchemaId) -> Option<&DeviceSchema> {
        self.schemas.get(id)
    }

    /// Iterates the bundled schemas in identifier order.
    pub fn schemas(&self) -> impl Iterator<Item = &DeviceSchema> {
        self.schemas.values()
    }

    /// Applies a filter, search, sort and page to the bundled schemas.
    #[must_use]
    pub fn page(&self, query: &DeviceSchemaQuery) -> DeviceSchemaPage<DeviceSchema> {
        let matches = filter_and_sort(self.schemas.values(), query, &BTreeSet::new());
        paginate(self.revision.clone(), matches, query)
    }

    /// Finds the most specific bundled schema for a device identity.
    #[must_use]
    pub fn match_device(
        &self,
        kind: DeviceSchemaKind,
        manufacturer: Option<&str>,
        model: Option<&str>,
    ) -> Option<&DeviceSchema> {
        self.schemas
            .values()
            .filter_map(|schema| {
                schema_match_score(schema, kind, manufacturer, model).map(|score| (score, schema))
            })
            .max_by_key(|(score, _)| *score)
            .map(|(_, schema)| schema)
    }
}

/// Validates a schema against the device key scheme and channel typing.
///
/// # Errors
/// Returns the reason code of the first invalid member or mapping.
pub fn validate_device_schema_with_scheme(
    schema: &DeviceSchema,
) -> Result<(), DeviceSchemaViolation> {
    validate_device_schema(schema)?;
    for mapping in &schema.mappings {
        validate_mapping_against_scheme(mapping)?;
    }
    Ok(())
}

fn validate_mapping_against_scheme(
    mapping: &DeviceSchemaMapping,
) -> Result<(), DeviceSchemaViolation> {
    let source = parse_pattern(&mapping.source_key).ok_or(DeviceSchemaViolation {
        reason: "invalid_mapping_key",
    })?;
    let target = parse_pattern(&mapping.target_key).ok_or(DeviceSchemaViolation {
        reason: "invalid_mapping_key",
    })?;
    let source_placeholders: BTreeSet<&'static str> =
        source.iter().filter_map(PatternPart::placeholder).collect();
    let target_placeholders: BTreeSet<&'static str> =
        target.iter().filter_map(PatternPart::placeholder).collect();
    if !source_placeholders.contains("serial")
        || !target_placeholders.is_subset(&source_placeholders)
    {
        return Err(DeviceSchemaViolation {
            reason: "invalid_mapping_key",
        });
    }
    let target_sample = render_pattern(
        &mapping.target_key,
        &KeyCaptures {
            serial: Some("schema"),
            phase: Some("1"),
            tracker: Some("1"),
        },
    )
    .ok_or(DeviceSchemaViolation {
        reason: "invalid_target_key",
    })?;
    let parsed = device_channel(&target_sample).ok_or(DeviceSchemaViolation {
        reason: "invalid_target_key",
    })?;
    if mapping.target_key != parsed.definition.key {
        return Err(DeviceSchemaViolation {
            reason: "invalid_target_key",
        });
    }
    let expected_target_kind = match parsed.target {
        DeviceChannelTarget::Inverter { .. } => "inverter",
        DeviceChannelTarget::Tracker { .. } => "tracker",
        DeviceChannelTarget::Device { kind, .. } => match kind {
            DeviceChannelKind::Meter => "meter",
            DeviceChannelKind::Battery => "battery",
            DeviceChannelKind::Sensor => "sensor",
        },
    };
    if mapping.target_kind != expected_target_kind {
        return Err(DeviceSchemaViolation {
            reason: "mapping_target_kind_mismatch",
        });
    }
    if mapping.data_type != parsed.typing.value_type.name()
        || mapping.unit != parsed.typing.unit
        || mapping.scale != parsed.typing.scale
        || mapping.aggregation != parsed.typing.aggregation.name()
    {
        return Err(DeviceSchemaViolation {
            reason: "mapping_typing_mismatch",
        });
    }
    Ok(())
}

/// Filters, sorts and pages a set of schemas, merging user schemas over system
/// schemas with the same identifier.
#[must_use]
pub fn merge_and_page_device_schemas(
    system: &DeviceSchemaRegistry,
    user: &[DeviceSchema],
    query: &DeviceSchemaQuery,
) -> DeviceSchemaPage<DeviceSchema> {
    let shadowed: BTreeSet<&str> = user.iter().map(|schema| schema.id.0.as_str()).collect();
    let mut all: Vec<DeviceSchema> = user.to_vec();
    all.extend(
        system
            .schemas()
            .filter(|schema| !shadowed.contains(schema.id.0.as_str()))
            .cloned(),
    );
    let matches = filter_and_sort(all.iter(), query, &BTreeSet::new());
    paginate(system.revision.clone(), matches, query)
}

/// Finds the most specific schema for a device identity, preferring user
/// schemas over system schemas and exact model matches over contained ones.
#[must_use]
pub fn find_matching_schema<'a>(
    system: &'a DeviceSchemaRegistry,
    user: &'a [DeviceSchema],
    kind: DeviceSchemaKind,
    manufacturer: Option<&str>,
    model: Option<&str>,
) -> Option<&'a DeviceSchema> {
    let shadowed: BTreeSet<&str> = user.iter().map(|schema| schema.id.0.as_str()).collect();
    let mut candidates: Vec<&DeviceSchema> = user.iter().collect();
    candidates.extend(
        system
            .schemas()
            .filter(|schema| !shadowed.contains(schema.id.0.as_str())),
    );
    candidates
        .into_iter()
        .max_by_key(|schema| {
            let score = schema_match_score(schema, kind, manufacturer, model).unwrap_or(0);
            let source = u8::from(schema.source == DeviceSchemaSource::User);
            (score, source)
        })
        .filter(|schema| schema_match_score(schema, kind, manufacturer, model).is_some())
}

fn filter_and_sort<'a>(
    schemas: impl Iterator<Item = &'a DeviceSchema>,
    query: &DeviceSchemaQuery,
    excluded: &BTreeSet<&str>,
) -> Vec<DeviceSchema> {
    let search = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|text| !text.is_empty());
    let manufacturer = query
        .manufacturer
        .as_deref()
        .map(normalize_device_identity)
        .filter(|text| !text.is_empty());
    let mut matches: Vec<DeviceSchema> = schemas
        .filter(|schema| !excluded.contains(schema.id.0.as_str()))
        .filter(|schema| {
            query.kind.is_none_or(|kind| schema.kind == kind)
                && query.source.is_none_or(|source| schema.source == source)
                && manufacturer.as_ref().is_none_or(|expected| {
                    normalize_device_identity(&schema.manufacturer) == *expected
                })
                && search.is_none_or(|needle| {
                    let haystack = format!(
                        "{} {} {} {}",
                        schema.id.0,
                        schema.manufacturer,
                        schema.model,
                        schema.description.clone().unwrap_or_default()
                    )
                    .to_lowercase();
                    haystack.contains(&needle.to_lowercase())
                })
        })
        .cloned()
        .collect();
    matches.sort_by_key(|schema| {
        (
            schema.manufacturer.to_lowercase(),
            schema.model.to_lowercase(),
            schema.id.0.clone(),
        )
    });
    matches
}

fn paginate<T>(
    revision: CatalogRevision,
    items: Vec<T>,
    query: &DeviceSchemaQuery,
) -> DeviceSchemaPage<T> {
    let total = items.len();
    let limit = query.limit.clamp(1, MAXIMUM_PAGE_SIZE);
    DeviceSchemaPage {
        revision,
        total,
        offset: query.offset,
        limit,
        items: items.into_iter().skip(query.offset).take(limit).collect(),
    }
}

#[derive(Clone, Debug)]
enum PatternPart {
    Literal(String),
    Serial,
    Phase,
    Tracker,
}

impl PatternPart {
    const fn placeholder(&self) -> Option<&'static str> {
        match self {
            Self::Serial => Some("serial"),
            Self::Phase => Some("phase"),
            Self::Tracker => Some("tracker"),
            Self::Literal(_) => None,
        }
    }
}

fn parse_pattern(pattern: &str) -> Option<Vec<PatternPart>> {
    let mut parts = Vec::new();
    let mut rest = pattern;
    while !rest.is_empty() {
        if let Some(open) = rest.find('{') {
            if open > 0 {
                parts.push(PatternPart::Literal(rest[..open].to_owned()));
            }
            let after = &rest[open..];
            let close = after.find('}')?;
            let name = &after[1..close];
            let placeholder = match name {
                "serial" => PatternPart::Serial,
                "phase" => PatternPart::Phase,
                "tracker" => PatternPart::Tracker,
                _ => return None,
            };
            if parts
                .last()
                .is_some_and(|part| part.placeholder().is_some())
            {
                return None;
            }
            parts.push(placeholder);
            rest = &after[close + 1..];
        } else {
            if rest.contains('}') {
                return None;
            }
            parts.push(PatternPart::Literal(rest.to_owned()));
            rest = "";
        }
    }
    Some(parts)
}

#[derive(Clone, Copy, Debug, Default)]
struct KeyCaptures<'a> {
    serial: Option<&'a str>,
    phase: Option<&'a str>,
    tracker: Option<&'a str>,
}

/// Matches a key against a schema pattern, capturing placeholders.
fn match_pattern<'a>(pattern: &str, key: &'a str) -> Option<KeyCaptures<'a>> {
    let parts = parse_pattern(pattern)?;
    let mut captures = KeyCaptures::default();
    let mut position = 0usize;
    for (index, part) in parts.iter().enumerate() {
        match part {
            PatternPart::Literal(literal) => {
                if !key[position..].starts_with(literal.as_str()) {
                    return None;
                }
                position += literal.len();
            }
            PatternPart::Serial | PatternPart::Phase | PatternPart::Tracker => {
                let next_literal = parts[index + 1..].iter().find_map(|part| match part {
                    PatternPart::Literal(literal) => Some(literal.as_str()),
                    _ => None,
                });
                let end = match next_literal {
                    Some(literal) => position + key[position..].find(literal)?,
                    None => key.len(),
                };
                let value = &key[position..end];
                if value.is_empty() {
                    return None;
                }
                match part {
                    PatternPart::Serial => {
                        if value.bytes().any(|byte| {
                            !(byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
                        }) {
                            return None;
                        }
                        captures.serial = Some(value);
                    }
                    PatternPart::Phase => {
                        if !matches!(value, "1" | "2" | "3") {
                            return None;
                        }
                        captures.phase = Some(value);
                    }
                    PatternPart::Tracker => {
                        let number: u8 = value.parse().ok()?;
                        if number == 0 || value != number.to_string() {
                            return None;
                        }
                        captures.tracker = Some(value);
                    }
                    PatternPart::Literal(_) => return None,
                }
                position = end;
            }
        }
    }
    (position == key.len()).then_some(captures)
}

fn render_pattern(pattern: &str, captures: &KeyCaptures<'_>) -> Option<String> {
    let parts = parse_pattern(pattern)?;
    let mut rendered = String::with_capacity(pattern.len() + 16);
    for part in parts {
        match part {
            PatternPart::Literal(literal) => rendered.push_str(&literal),
            PatternPart::Serial => rendered.push_str(captures.serial?),
            PatternPart::Phase => rendered.push_str(captures.phase?),
            PatternPart::Tracker => rendered.push_str(captures.tracker?),
        }
    }
    Some(rendered)
}

/// Looks up the schema mapping for a reported source key and returns the
/// canonical key it maps to.
#[must_use]
pub fn schema_mapping_for_key<'a>(
    schema: &'a DeviceSchema,
    source_key: &str,
) -> Option<(&'a DeviceSchemaMapping, String)> {
    for mapping in &schema.mappings {
        if let Some(captures) = match_pattern(&mapping.source_key, source_key) {
            let target = render_pattern(&mapping.target_key, &captures)?;
            return Some((mapping, target));
        }
    }
    None
}

/// Finds the schema mapping declared for a canonical channel key.
#[must_use]
pub fn schema_mapping_for_target_key<'a>(
    schema: &'a DeviceSchema,
    channel_key: &str,
) -> Option<&'a DeviceSchemaMapping> {
    schema
        .mappings
        .iter()
        .find(|mapping| match_pattern(&mapping.target_key, channel_key).is_some())
}

/// Whether a canonical channel key is declared by a schema.
#[must_use]
pub fn schema_declares_channel(schema: &DeviceSchema, channel_key: &str) -> bool {
    schema_mapping_for_target_key(schema, channel_key).is_some()
}

/// Resolves the normalized operating state of a mapped status code.
#[must_use]
pub fn mapped_status_state(mapping: &DeviceSchemaMapping, code: i64) -> Option<OperatingState> {
    mapping
        .status_labels
        .iter()
        .find(|label| label.code == code)
        .and_then(|label| label.state.as_deref())
        .and_then(OperatingState::parse)
}

/// Turns a canonical status channel key into the matching state channel key.
#[must_use]
pub fn state_key_for_status_key(status_key: &str) -> Option<String> {
    status_key
        .strip_suffix(".status")
        .map(|prefix| format!("{prefix}.state"))
}

/// Resolves the channel readings of a device through its matched schema.
///
/// A source key matching a mapping is stored under the mapping's canonical
/// target key with the mapping attached. When a mapped status code names a
/// normalized state and the device did not report a state value, a state
/// reading is derived from it.
#[must_use]
pub fn mapped_device_readings<'a>(
    device: &IngestDeviceValues,
    schema: Option<&'a DeviceSchema>,
) -> Vec<(String, ChannelReading, Option<&'a DeviceSchemaMapping>)> {
    let raw = device_channel_readings(device);
    let Some(schema) = schema else {
        return raw
            .into_iter()
            .map(|(key, reading)| (key, reading, None))
            .collect();
    };
    let mut readings = Vec::with_capacity(raw.len());
    let mut has_state = false;
    let mut derived_states: Vec<(String, String)> = Vec::new();
    for (key, reading) in raw {
        let (mapped_key, mapping) = match schema_mapping_for_key(schema, &key) {
            Some((mapping, target)) => (target, Some(mapping)),
            None => (key, None),
        };
        if mapped_key.strip_suffix(".state").is_some() {
            has_state = true;
        }
        if let Some(mapping) = mapping
            && mapping.target_key.ends_with(".status")
            && let Some(code) = reading.value.and_then(|value| value.at_scale(0))
            && let Some(state) = mapped_status_state(mapping, code)
            && let Some(state_key) = state_key_for_status_key(&mapped_key)
        {
            derived_states.push((state_key, state.as_str().to_owned()));
        }
        readings.push((mapped_key, reading, mapping));
    }
    if !has_state {
        for (state_key, state_name) in derived_states {
            if readings.iter().any(|(key, _, _)| *key == state_key) {
                continue;
            }
            let Some(state) = OperatingState::parse(&state_name) else {
                continue;
            };
            let mapping = schema_mapping_for_target_key(schema, &state_key);
            readings.push((
                state_key,
                ChannelReading {
                    value: Some(DecimalValue::integer(state.code())),
                    ..ChannelReading::default()
                },
                mapping,
            ));
        }
    }
    readings
}
