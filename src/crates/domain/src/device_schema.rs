//! Model-level device schemas: identity, technical attributes and channel
//! mappings provided by the system or defined by a user.

use serde::{Deserialize, Serialize};

use crate::OperatingState;

/// Longest identifier of a device schema.
pub const MAXIMUM_DEVICE_SCHEMA_ID_CHARACTERS: usize = 80;
/// Longest manufacturer or model name of a device schema.
pub const MAXIMUM_DEVICE_SCHEMA_NAME_CHARACTERS: usize = 120;
/// Longest description of a device schema.
pub const MAXIMUM_DEVICE_SCHEMA_DESCRIPTION_CHARACTERS: usize = 500;
/// Longest alias of a model designation.
pub const MAXIMUM_DEVICE_SCHEMA_ALIASES: usize = 16;
/// Largest number of channel mappings one schema may declare.
pub const MAXIMUM_DEVICE_SCHEMA_MAPPINGS: usize = 256;
/// Largest number of status-code labels one mapping may declare.
pub const MAXIMUM_DEVICE_SCHEMA_STATUS_LABELS: usize = 256;
/// Longest channel key or key pattern of a mapping.
pub const MAXIMUM_DEVICE_SCHEMA_KEY_CHARACTERS: usize = 160;
/// Longest unit string of a mapping.
pub const MAXIMUM_DEVICE_SCHEMA_UNIT_CHARACTERS: usize = 20;

/// Stable identifier of a device schema.
#[derive(Clone, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(transparent)]
pub struct DeviceSchemaId(pub String);

/// Equipment kind a device schema describes.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceSchemaKind {
    Inverter,
    Meter,
    Battery,
    Sensor,
    SolarModule,
}

impl DeviceSchemaKind {
    /// Every kind a schema may describe.
    pub const ALL: [Self; 5] = [
        Self::Inverter,
        Self::Meter,
        Self::Battery,
        Self::Sensor,
        Self::SolarModule,
    ];

    /// Stable wire name of the kind.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Inverter => "inverter",
            Self::Meter => "meter",
            Self::Battery => "battery",
            Self::Sensor => "sensor",
            Self::SolarModule => "solar_module",
        }
    }

    /// Reads a kind from its wire name.
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "inverter" => Some(Self::Inverter),
            "meter" => Some(Self::Meter),
            "battery" => Some(Self::Battery),
            "sensor" => Some(Self::Sensor),
            "solar_module" => Some(Self::SolarModule),
            _ => None,
        }
    }

    /// Whether a device of this kind emits telemetry channels.
    #[must_use]
    pub const fn emits_telemetry(self) -> bool {
        !matches!(self, Self::SolarModule)
    }
}

/// Who provided a device schema.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceSchemaSource {
    /// Bundled with the running release; read-only.
    System,
    /// Created by a user of the system.
    User,
}

/// Kind-specific technical defaults of a schema.
#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaAttributes {
    /// Rated AC power of an inverter or peak power of a solar module, in watts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rated_power_watts: Option<u32>,
    /// Number of AC phases of an inverter or meter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phase_count: Option<u8>,
    /// Number of MPPT trackers of an inverter.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mppt_count: Option<u8>,
    /// Energy capacity of a battery in watt-hours.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capacity_wh: Option<u32>,
    /// Nominal voltage of a battery in millivolts.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nominal_voltage_millivolts: Option<u32>,
    /// Module efficiency of a solar module in basis points.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub efficiency_basis_points: Option<u16>,
    /// Default meter role (`grid`, `consumption`, `production` or `submeter`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub meter_role: Option<String>,
}

/// Meaning of one numeric code a mapped status channel reports.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaStatusLabel {
    pub code: i64,
    pub label: String,
    /// Normalized operating state the code stands for, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state: Option<String>,
}

/// One channel mapping of a device schema.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaMapping {
    /// Key or field name the source reports, with optional `{serial}`,
    /// `{phase}` and `{tracker}` placeholders.
    pub source_key: String,
    /// Canonical `PVLog` channel key the source key maps to.
    pub target_key: String,
    /// Name shown for the channel unless the owner renames it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    /// `integer`, `decimal`, `boolean` or `counter`.
    pub data_type: String,
    pub unit: String,
    /// Decimal places of the stored integer, 0 to 9.
    pub scale: u8,
    /// `mean`, `sum`, `min`, `max`, `last` or `counter_delta`.
    pub aggregation: String,
    /// Canonical target kind of the mapped channel.
    pub target_kind: String,
    /// Status codes and their meanings, for status channels.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub status_labels: Vec<DeviceSchemaStatusLabel>,
}

/// A model-level device schema with its mappings and technical attributes.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchema {
    pub id: DeviceSchemaId,
    pub kind: DeviceSchemaKind,
    pub manufacturer: String,
    pub model: String,
    /// Alternative model designations the same schema matches.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub model_aliases: Vec<String>,
    /// Revision of the schema document, such as the bundled catalog revision.
    pub revision: String,
    pub source: DeviceSchemaSource,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Equipment catalog entry this schema describes, when bundled.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub catalog_entry_id: Option<String>,
    #[serde(default)]
    pub attributes: DeviceSchemaAttributes,
    #[serde(default)]
    pub mappings: Vec<DeviceSchemaMapping>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at_epoch_millis: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at_epoch_millis: Option<i64>,
    /// Positive version of the stored document; 1 for bundled schemas.
    #[serde(default = "default_version")]
    pub version: u64,
}

const fn default_version() -> u64 {
    1
}

/// A validation failure of a device schema, naming the offending member.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct DeviceSchemaViolation {
    /// Code of the first invalid member, compatible with API problem details.
    pub reason: &'static str,
}

impl DeviceSchemaViolation {
    const fn new(reason: &'static str) -> Self {
        Self { reason }
    }
}

/// Checks that a schema identifier is a lowercase slug.
#[must_use]
pub fn valid_device_schema_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAXIMUM_DEVICE_SCHEMA_ID_CHARACTERS
        && id.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

/// Normalizes a manufacturer or model for identity matching.
///
/// Case is folded, separators become spaces and repeated whitespace collapses,
/// so `Sunny Boy 5000TL (SB 5000TL-20)` and `SB 5000TL 20` compare by tokens.
#[must_use]
pub fn normalize_device_identity(value: &str) -> String {
    let mut normalized = String::with_capacity(value.len());
    let mut separated = true;
    for character in value.chars() {
        if character.is_ascii_alphanumeric() {
            normalized.push(character.to_ascii_lowercase());
            separated = false;
        } else if !separated {
            normalized.push(' ');
            separated = true;
        }
    }
    while normalized.ends_with(' ') {
        normalized.pop();
    }
    normalized
}

/// Whether `needle` occurs in `haystack` as a whole sequence of tokens.
#[must_use]
pub fn identity_contains(haystack: &str, needle: &str) -> bool {
    let haystack: Vec<&str> = haystack.split_whitespace().collect();
    let needle: Vec<&str> = needle.split_whitespace().collect();
    if needle.is_empty() || needle.len() > haystack.len() {
        return false;
    }
    haystack
        .windows(needle.len())
        .any(|window| window == needle.as_slice())
}

/// Validates the identity, attributes and mappings of a device schema.
///
/// # Errors
/// Returns the reason code of the first invalid member.
pub fn validate_device_schema(schema: &DeviceSchema) -> Result<(), DeviceSchemaViolation> {
    if !valid_device_schema_id(&schema.id.0) {
        return Err(DeviceSchemaViolation::new("invalid_id"));
    }
    if !valid_identity_text(&schema.manufacturer) || !valid_identity_text(&schema.model) {
        return Err(DeviceSchemaViolation::new("invalid_identity"));
    }
    if schema.model_aliases.len() > MAXIMUM_DEVICE_SCHEMA_ALIASES
        || schema
            .model_aliases
            .iter()
            .any(|alias| !valid_identity_text(alias))
    {
        return Err(DeviceSchemaViolation::new("invalid_model_aliases"));
    }
    if schema.revision.trim().is_empty()
        || schema.revision.chars().count() > MAXIMUM_DEVICE_SCHEMA_NAME_CHARACTERS
    {
        return Err(DeviceSchemaViolation::new("invalid_revision"));
    }
    if schema.description.as_ref().is_some_and(|text| {
        text.chars().count() > MAXIMUM_DEVICE_SCHEMA_DESCRIPTION_CHARACTERS
            || text.chars().any(char::is_control)
    }) {
        return Err(DeviceSchemaViolation::new("invalid_description"));
    }
    if schema.version == 0 {
        return Err(DeviceSchemaViolation::new("invalid_version"));
    }
    if schema.catalog_entry_id.as_ref().is_some_and(|entry| {
        !matches!(
            schema.kind,
            DeviceSchemaKind::Inverter | DeviceSchemaKind::SolarModule
        ) || !valid_identity_text(entry)
    }) {
        return Err(DeviceSchemaViolation::new("invalid_catalog_entry"));
    }
    validate_attributes(schema.kind, &schema.attributes)?;
    if schema.mappings.len() > MAXIMUM_DEVICE_SCHEMA_MAPPINGS {
        return Err(DeviceSchemaViolation::new("too_many_mappings"));
    }
    if schema.kind == DeviceSchemaKind::SolarModule && !schema.mappings.is_empty() {
        return Err(DeviceSchemaViolation::new("solar_module_mappings"));
    }
    let mut source_keys = std::collections::BTreeSet::new();
    for mapping in &schema.mappings {
        validate_mapping(schema.kind, mapping)?;
        if !source_keys.insert(mapping.source_key.as_str()) {
            return Err(DeviceSchemaViolation::new("duplicate_source_key"));
        }
    }
    Ok(())
}

fn valid_identity_text(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty()
        && trimmed.chars().count() <= MAXIMUM_DEVICE_SCHEMA_NAME_CHARACTERS
        && !trimmed.chars().any(char::is_control)
}

fn validate_attributes(
    kind: DeviceSchemaKind,
    attributes: &DeviceSchemaAttributes,
) -> Result<(), DeviceSchemaViolation> {
    let allowed = match kind {
        DeviceSchemaKind::Inverter => {
            attributes.capacity_wh.is_none()
                && attributes.nominal_voltage_millivolts.is_none()
                && attributes.efficiency_basis_points.is_none()
                && attributes.meter_role.is_none()
        }
        DeviceSchemaKind::Meter => {
            attributes.rated_power_watts.is_none()
                && attributes.mppt_count.is_none()
                && attributes.capacity_wh.is_none()
                && attributes.nominal_voltage_millivolts.is_none()
                && attributes.efficiency_basis_points.is_none()
        }
        DeviceSchemaKind::Battery => {
            attributes.rated_power_watts.is_none()
                && attributes.phase_count.is_none()
                && attributes.mppt_count.is_none()
                && attributes.efficiency_basis_points.is_none()
                && attributes.meter_role.is_none()
        }
        DeviceSchemaKind::Sensor => {
            attributes.rated_power_watts.is_none()
                && attributes.phase_count.is_none()
                && attributes.mppt_count.is_none()
                && attributes.capacity_wh.is_none()
                && attributes.nominal_voltage_millivolts.is_none()
                && attributes.efficiency_basis_points.is_none()
                && attributes.meter_role.is_none()
        }
        DeviceSchemaKind::SolarModule => {
            attributes.phase_count.is_none()
                && attributes.mppt_count.is_none()
                && attributes.capacity_wh.is_none()
                && attributes.nominal_voltage_millivolts.is_none()
                && attributes.meter_role.is_none()
        }
    };
    if !allowed {
        return Err(DeviceSchemaViolation::new("invalid_attributes"));
    }
    if attributes.rated_power_watts == Some(0)
        || attributes.capacity_wh == Some(0)
        || attributes.nominal_voltage_millivolts == Some(0)
        || attributes.efficiency_basis_points == Some(0)
    {
        return Err(DeviceSchemaViolation::new("invalid_attributes"));
    }
    if attributes
        .efficiency_basis_points
        .is_some_and(|value| value > 10_000)
        || attributes
            .phase_count
            .is_some_and(|value| !(1..=3).contains(&value))
        || attributes.mppt_count == Some(0)
        || attributes
            .meter_role
            .as_deref()
            .is_some_and(|role| !matches!(role, "grid" | "consumption" | "production" | "submeter"))
    {
        return Err(DeviceSchemaViolation::new("invalid_attributes"));
    }
    Ok(())
}

fn validate_mapping(
    kind: DeviceSchemaKind,
    mapping: &DeviceSchemaMapping,
) -> Result<(), DeviceSchemaViolation> {
    if !valid_key_pattern(&mapping.source_key) || !valid_key_pattern(&mapping.target_key) {
        return Err(DeviceSchemaViolation::new("invalid_mapping_key"));
    }
    if mapping
        .display_name
        .as_ref()
        .is_some_and(|name| !valid_identity_text(name))
    {
        return Err(DeviceSchemaViolation::new("invalid_mapping_name"));
    }
    if !matches!(
        mapping.data_type.as_str(),
        "integer" | "decimal" | "boolean" | "counter"
    ) {
        return Err(DeviceSchemaViolation::new("invalid_data_type"));
    }
    if mapping.unit.trim().is_empty()
        || mapping.unit.chars().count() > MAXIMUM_DEVICE_SCHEMA_UNIT_CHARACTERS
        || mapping.unit.chars().any(char::is_control)
        || mapping.scale > 9
    {
        return Err(DeviceSchemaViolation::new("invalid_unit"));
    }
    if !matches!(
        mapping.aggregation.as_str(),
        "mean" | "sum" | "min" | "max" | "last" | "counter_delta"
    ) {
        return Err(DeviceSchemaViolation::new("invalid_aggregation"));
    }
    let target_allowed = match kind {
        DeviceSchemaKind::Inverter => {
            matches!(mapping.target_kind.as_str(), "inverter" | "tracker")
        }
        DeviceSchemaKind::Meter => mapping.target_kind == "meter",
        DeviceSchemaKind::Battery => mapping.target_kind == "battery",
        DeviceSchemaKind::Sensor => mapping.target_kind == "sensor",
        DeviceSchemaKind::SolarModule => false,
    };
    if !target_allowed {
        return Err(DeviceSchemaViolation::new("invalid_target_kind"));
    }
    if !mapping.status_labels.is_empty() && mapping.unit != "code" {
        return Err(DeviceSchemaViolation::new("status_labels_not_status"));
    }
    if mapping.status_labels.len() > MAXIMUM_DEVICE_SCHEMA_STATUS_LABELS {
        return Err(DeviceSchemaViolation::new("too_many_status_labels"));
    }
    let mut codes = std::collections::BTreeSet::new();
    for label in &mapping.status_labels {
        if !codes.insert(label.code)
            || label.label.trim().is_empty()
            || label.label.chars().count() > MAXIMUM_DEVICE_SCHEMA_NAME_CHARACTERS
            || label.label.chars().any(char::is_control)
        {
            return Err(DeviceSchemaViolation::new("invalid_status_label"));
        }
        if label
            .state
            .as_deref()
            .is_some_and(|state| OperatingState::parse(state).is_none())
        {
            return Err(DeviceSchemaViolation::new("invalid_status_state"));
        }
    }
    Ok(())
}

fn valid_key_pattern(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= MAXIMUM_DEVICE_SCHEMA_KEY_CHARACTERS
        && key.bytes().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-' | b'{' | b'}')
        })
        && !key.contains("{}")
}

/// Ranks how well a schema matches a device identity.
///
/// Returns `None` when the kind differs, a stated manufacturer differs, or the
/// model matches neither the schema model nor one of its aliases.
#[must_use]
pub fn schema_match_score(
    schema: &DeviceSchema,
    kind: DeviceSchemaKind,
    manufacturer: Option<&str>,
    model: Option<&str>,
) -> Option<u8> {
    if schema.kind != kind {
        return None;
    }
    if let Some(manufacturer) = manufacturer.map(normalize_device_identity)
        && !manufacturer.is_empty()
    {
        let schema_manufacturer = normalize_device_identity(&schema.manufacturer);
        if !identity_contains(&schema_manufacturer, &manufacturer)
            && !identity_contains(&manufacturer, &schema_manufacturer)
        {
            return None;
        }
    }
    let model = model.map(normalize_device_identity)?;
    if model.is_empty() {
        return None;
    }
    let mut best = None;
    for candidate in std::iter::once(&schema.model).chain(schema.model_aliases.iter()) {
        let candidate = normalize_device_identity(candidate);
        let score = if candidate == model {
            4
        } else if identity_contains(&candidate, &model) || identity_contains(&model, &candidate) {
            2
        } else {
            continue;
        };
        best = Some(best.map_or(score, |current: u8| current.max(score)));
    }
    best
}
