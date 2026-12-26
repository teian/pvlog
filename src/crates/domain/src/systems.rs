use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use time::Date;

use crate::{
    AccountId, ChannelId, CurrencyCode, EffectiveInverterCapacity, EffectiveStringCapacity,
    EffectiveSystemCapacity, EquipmentId, ForecastCompleteness, ForecastCompletenessReason,
    ForecastInputSnapshot, ForecastSettings, IanaTimezone, InverterId, Money,
    SolarModuleSpecificationSnapshot, StringId, SystemId, TariffId, ValidationError, Visibility,
    Watts,
};

/// Half-open effective date range where an omitted end means indefinitely active.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct EffectivePeriod {
    pub valid_from: Date,
    pub valid_until: Option<Date>,
}

impl EffectivePeriod {
    /// Creates a non-empty effective range.
    ///
    /// # Errors
    ///
    /// Returns an error when the end is not later than the start.
    pub fn new(valid_from: Date, valid_until: Option<Date>) -> Result<Self, ValidationError> {
        if valid_until.is_some_and(|end| end <= valid_from) {
            Err(ValidationError::new(
                "invalid_effective_period",
                "valid_until",
                "effective period end must be later than its start",
            ))
        } else {
            Ok(Self {
                valid_from,
                valid_until,
            })
        }
    }

    /// Reports whether the date falls within the half-open range.
    #[must_use]
    pub fn contains(self, date: Date) -> bool {
        date >= self.valid_from && self.valid_until.is_none_or(|end| date < end)
    }
}

/// Recurring daily shading of a PV string between two local times of day.
#[derive(Clone, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StringShading {
    /// Minutes after local midnight at which the shading starts.
    pub from_minute_of_day: u16,
    /// Minutes after local midnight at which the shading ends.
    pub to_minute_of_day: u16,
    /// What casts the shadow, as the owner describes it.
    #[serde(default)]
    pub label: String,
    /// Share of the string's output lost while shaded; 10000 is all of it.
    pub loss_basis_points: u16,
}

impl StringShading {
    /// Most shading entries one string may carry.
    pub const MAXIMUM_ENTRIES: usize = 24;

    /// Reports whether the entry describes a non-empty span within one day and a possible loss.
    #[must_use]
    pub const fn is_valid(&self) -> bool {
        self.from_minute_of_day < self.to_minute_of_day
            && self.to_minute_of_day <= 1_440
            && self.loss_basis_points <= 10_000
    }
}

/// Bounds of a module's power temperature coefficient in ppm per degree Celsius.
pub const TEMPERATURE_COEFFICIENT_PPM_RANGE: std::ops::RangeInclusive<i32> = -20_000..=0;

/// Photovoltaic system aggregate configuration.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct PvSystem {
    pub id: SystemId,
    pub account_id: AccountId,
    pub name: String,
    pub description: Option<String>,
    pub timezone: IanaTimezone,
    pub commissioning_date: Date,
    pub country_code: Option<String>,
    pub latitude_microdegrees: Option<i32>,
    pub longitude_microdegrees: Option<i32>,
    pub status_interval_seconds: u32,
    pub lifecycle: SystemLifecycle,
    pub privacy: SystemPrivacy,
    pub calculation: CalculationSettings,
    pub inverters: Vec<Inverter>,
}

impl PvSystem {
    /// Validates ownership throughout the system → inverter → string aggregate.
    ///
    /// # Errors
    /// Returns a validation error when a child belongs to another aggregate or an inverter has no
    /// strings.
    pub fn validate_hierarchy(&self) -> Result<(), ValidationError> {
        for inverter in &self.inverters {
            if inverter.system_id != self.id {
                return Err(ValidationError::new(
                    "invalid_inverter_parent",
                    "inverters.system_id",
                    "inverter must belong to the containing system",
                ));
            }
            if inverter.strings.iter().any(|string| {
                string
                    .tracker_number
                    .is_some_and(|number| !(1..=255).contains(&number))
            }) {
                return Err(ValidationError::new(
                    "invalid_tracker_number",
                    "inverters.strings.tracker",
                    "tracker number must be between 1 and 255",
                ));
            }
            if inverter
                .strings
                .iter()
                .any(|string| string.inverter_id != inverter.id)
            {
                return Err(ValidationError::new(
                    "invalid_string_parent",
                    "inverters.strings.inverter_id",
                    "PV string must belong to the containing inverter",
                ));
            }
        }
        Ok(())
    }

    /// Aggregates the strings of one inverter effective on `date`.
    ///
    /// # Errors
    ///
    /// Returns an error for overlapping string versions, contradictory or
    /// non-positive string capacity, or arithmetic overflow.
    fn effective_strings(
        &self,
        inverter: &Inverter,
        date: Date,
        missing_reasons: &mut BTreeSet<ForecastCompletenessReason>,
    ) -> Result<(i64, i64, Vec<EffectiveStringCapacity>), ValidationError> {
        let mut seen_strings = BTreeSet::new();
        let mut inverter_capacity = 0_i64;
        let mut inverter_ready_capacity = 0_i64;
        let mut strings = Vec::new();
        for string in inverter
            .strings
            .iter()
            .filter(|string| string.period.contains(date))
        {
            if !seen_strings.insert(string.id) {
                return Err(ValidationError::new(
                    "overlapping_string_configuration",
                    "inverters.strings.period",
                    "multiple versions of one PV string are effective on the same date",
                ));
            }
            let capacity = string.derived_capacity()?;
            if let (Some(rated), Some(derived)) = (string.rated_power, capacity)
                && rated != derived
            {
                return Err(ValidationError::new(
                    "contradictory_string_capacity",
                    "inverters.strings.rated_power",
                    "total string peak power must equal module count times module peak power",
                ));
            }
            if let Some(rated) = capacity {
                let value = rated.value();
                if value <= 0 {
                    return Err(ValidationError::new(
                        "invalid_string_capacity",
                        "inverters.strings.rated_power",
                        "effective PV string peak power must be positive",
                    ));
                }
                inverter_capacity = checked_capacity_add(inverter_capacity, value)?;
            }

            let reasons = self.forecast_incomplete_reasons(string, date);
            let forecast_ready = reasons.is_empty();
            if forecast_ready && let Some(rated) = capacity {
                inverter_ready_capacity =
                    checked_capacity_add(inverter_ready_capacity, rated.value())?;
            } else {
                missing_reasons.extend(reasons.iter().copied());
            }
            strings.push(EffectiveStringCapacity {
                string_id: string.id,
                total_peak_power: capacity,
                forecast_ready,
                incomplete_reasons: reasons,
            });
        }
        Ok((inverter_capacity, inverter_ready_capacity, strings))
    }

    /// Selects the equipment configuration effective on `date` and aggregates DC capacity.
    ///
    /// # Errors
    ///
    /// Returns an error for overlapping active versions, non-positive nameplate capacity, or
    /// arithmetic overflow.
    pub fn effective_capacity_snapshot(
        &self,
        date: Date,
    ) -> Result<EffectiveSystemCapacity, ValidationError> {
        let mut seen_inverters = BTreeSet::new();
        let mut system_capacity = 0_i64;
        let mut ready_capacity = 0_i64;
        let mut missing_reasons = BTreeSet::new();
        let mut inverters = Vec::new();

        for inverter in self
            .inverters
            .iter()
            .filter(|inverter| inverter.period.contains(date))
        {
            if !seen_inverters.insert(inverter.id) {
                return Err(ValidationError::new(
                    "overlapping_inverter_configuration",
                    "inverters.period",
                    "multiple versions of one inverter are effective on the same date",
                ));
            }

            let (inverter_capacity, inverter_ready_capacity, strings) =
                self.effective_strings(inverter, date, &mut missing_reasons)?;

            system_capacity = checked_capacity_add(system_capacity, inverter_capacity)?;
            ready_capacity = checked_capacity_add(ready_capacity, inverter_ready_capacity)?;
            inverters.push(EffectiveInverterCapacity {
                inverter_id: inverter.id,
                total_peak_power: Watts::new(inverter_capacity),
                forecast_ready_peak_power: Watts::new(inverter_ready_capacity),
                strings,
            });
        }

        if inverters.is_empty() || system_capacity == 0 {
            missing_reasons.insert(ForecastCompletenessReason::NoEffectiveEquipment);
        }
        let completeness = if missing_reasons.is_empty() {
            ForecastCompleteness::Complete
        } else if ready_capacity > 0 {
            ForecastCompleteness::Partial {
                reasons: missing_reasons.into_iter().collect(),
            }
        } else {
            ForecastCompleteness::Unavailable {
                reasons: missing_reasons.into_iter().collect(),
            }
        };

        Ok(EffectiveSystemCapacity {
            system_id: self.id,
            effective_at: date,
            next_configuration_boundary: self
                .effective_configuration_boundaries()
                .into_iter()
                .find(|boundary| *boundary > date),
            total_peak_power: Watts::new(system_capacity),
            forecast_ready_peak_power: Watts::new(ready_capacity),
            inverters,
            completeness,
        })
    }

    /// Returns sorted unique equipment and forecast-setting effective-date boundaries.
    #[must_use]
    pub fn effective_configuration_boundaries(&self) -> Vec<Date> {
        let mut boundaries = BTreeSet::new();
        for inverter in &self.inverters {
            boundaries.insert(inverter.period.valid_from);
            boundaries.extend(inverter.period.valid_until);
            for string in &inverter.strings {
                boundaries.insert(string.period.valid_from);
                boundaries.extend(string.period.valid_until);
                if let Some(settings) = &string.forecast_settings {
                    boundaries.insert(settings.period.valid_from);
                    boundaries.extend(settings.period.valid_until);
                }
            }
        }
        boundaries.into_iter().collect()
    }

    fn forecast_incomplete_reasons(
        &self,
        string: &PvString,
        date: Date,
    ) -> Vec<ForecastCompletenessReason> {
        let mut reasons = BTreeSet::new();
        if self.latitude_microdegrees.is_none() || self.longitude_microdegrees.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingSystemLocation);
        }
        if string.panel_manufacturer.is_none() || string.panel_model.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingModuleIdentity);
        }
        if string.panel_count.is_none_or(|count| count == 0) || string.module_peak_power.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingModuleCapacity);
        }
        if string.module_specification_snapshot.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingModuleSpecification);
        }
        if string.orientation_degrees.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingOrientation);
        }
        if string.tilt_degrees.is_none() {
            reasons.insert(ForecastCompletenessReason::MissingTilt);
        }
        if string
            .forecast_settings
            .as_ref()
            .is_none_or(|settings| !settings.period.contains(date))
        {
            reasons.insert(ForecastCompletenessReason::MissingForecastSettings);
        }
        reasons.into_iter().collect()
    }
}

fn checked_capacity_add(current: i64, value: i64) -> Result<i64, ValidationError> {
    current.checked_add(value).ok_or_else(|| {
        ValidationError::new(
            "capacity_overflow",
            "inverters.strings.rated_power",
            "effective PV capacity exceeds the supported range",
        )
    })
}

/// Effective-dated inverter contained by one photovoltaic system aggregate.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Inverter {
    pub id: InverterId,
    pub system_id: SystemId,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub rated_power: Option<Watts>,
    pub period: EffectivePeriod,
    pub strings: Vec<PvString>,
}

/// Effective-dated photovoltaic string contained by one inverter.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct PvString {
    pub id: StringId,
    pub inverter_id: InverterId,
    pub name: String,
    /// Tracker (MPPT) number the string is connected to; several strings may share one tracker.
    pub tracker_number: Option<u8>,
    pub panel_count: Option<u32>,
    pub panel_manufacturer: Option<String>,
    pub panel_model: Option<String>,
    pub module_peak_power: Option<Watts>,
    /// Derived string peak power; absent unless module count and peak power are both known.
    pub rated_power: Option<Watts>,
    pub module_specification_snapshot: Option<SolarModuleSpecificationSnapshot>,
    pub orientation_degrees: Option<u16>,
    pub tilt_degrees: Option<u8>,
    pub period: EffectivePeriod,
    pub forecast_settings: Option<ForecastSettings>,
}

impl PvString {
    /// Peak power derived from module count and peak power per module.
    ///
    /// Returns `None` while either value is absent; a product that overflows
    /// the signed 64-bit watt range is an error.
    ///
    /// # Errors
    ///
    /// Returns an error when module count times peak power overflows.
    pub fn derived_capacity(&self) -> Result<Option<Watts>, ValidationError> {
        let Some((count, peak)) = self.panel_count.zip(self.module_peak_power) else {
            return Ok(None);
        };
        if count == 0 {
            return Err(ValidationError::new(
                "invalid_module_count",
                "inverters.strings.panel_count",
                "module count must be positive",
            ));
        }
        if peak.value() <= 0 {
            return Err(ValidationError::new(
                "invalid_module_power",
                "inverters.strings.module_peak_power",
                "module peak power must be positive",
            ));
        }
        let total = i64::from(count).checked_mul(peak.value()).ok_or_else(|| {
            ValidationError::new(
                "capacity_overflow",
                "inverters.strings.module_peak_power",
                "derived PV string peak power exceeds the supported range",
            )
        })?;
        Ok(Some(Watts::new(total)))
    }

    /// Captures the configured forecast inputs when explicit effective settings exist.
    #[must_use]
    pub fn forecast_input_snapshot(&self) -> Option<ForecastInputSnapshot> {
        self.forecast_settings
            .clone()
            .map(|settings| ForecastInputSnapshot::from_pv_string(self, settings))
    }
}

/// System lifecycle independent from public visibility.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SystemLifecycle {
    Active,
    Archived,
    PendingDeletion,
}

/// Privacy and discovery policy.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct SystemPrivacy {
    pub visibility: Visibility,
    pub discoverable: bool,
    pub location_precision: GeographicPrecision,
}

impl Default for SystemPrivacy {
    fn default() -> Self {
        Self {
            visibility: Visibility::Private,
            discoverable: false,
            location_precision: GeographicPrecision::Hidden,
        }
    }
}

/// Maximum location detail exposed outside the owning account.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum GeographicPrecision {
    #[default]
    Hidden,
    Country,
    Region,
    Approximate,
    Exact,
}

/// Effective nameplate capacity.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
pub struct CapacityPeriod {
    pub period: EffectivePeriod,
    pub capacity: Watts,
}

/// Effective-dated equipment attached to a system.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Equipment {
    pub id: EquipmentId,
    pub system_id: SystemId,
    pub kind: EquipmentKind,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub rated_power: Option<Watts>,
    /// Role of a meter in the system's energy flows; absent for other kinds.
    pub meter_role: Option<MeterRole>,
    /// Energy capacity of a battery in watt-hours.
    pub capacity_wh: Option<i64>,
    pub period: EffectivePeriod,
}

/// Portable equipment classification.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EquipmentKind {
    Battery,
    Meter,
    Sensor,
    Other,
}

/// Kind of telemetry device a source reports.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DeviceKind {
    Inverter,
    Meter,
    Battery,
    Sensor,
}

impl DeviceKind {
    /// Stable wire name of the kind.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Inverter => "inverter",
            Self::Meter => "meter",
            Self::Battery => "battery",
            Self::Sensor => "sensor",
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
            _ => None,
        }
    }
}

/// SunSpec-inspired normalized operating state of a device.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OperatingState {
    Off,
    Sleeping,
    Starting,
    Running,
    Limited,
    Standby,
    Fault,
    Test,
    Unknown,
}

impl OperatingState {
    /// Stable wire name of the state.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Sleeping => "sleeping",
            Self::Starting => "starting",
            Self::Running => "running",
            Self::Limited => "limited",
            Self::Standby => "standby",
            Self::Fault => "fault",
            Self::Test => "test",
            Self::Unknown => "unknown",
        }
    }

    /// Reads a state from its wire name.
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "off" => Some(Self::Off),
            "sleeping" => Some(Self::Sleeping),
            "starting" => Some(Self::Starting),
            "running" => Some(Self::Running),
            "limited" => Some(Self::Limited),
            "standby" => Some(Self::Standby),
            "fault" => Some(Self::Fault),
            "test" => Some(Self::Test),
            "unknown" => Some(Self::Unknown),
            _ => None,
        }
    }

    /// Stable integer code stored on a state channel.
    #[must_use]
    pub const fn code(self) -> i64 {
        match self {
            Self::Off => 0,
            Self::Sleeping => 1,
            Self::Starting => 2,
            Self::Running => 3,
            Self::Limited => 4,
            Self::Standby => 5,
            Self::Fault => 6,
            Self::Test => 7,
            Self::Unknown => 8,
        }
    }

    /// Reads the state of a stored state-channel code.
    #[must_use]
    pub const fn from_code(code: i64) -> Option<Self> {
        match code {
            0 => Some(Self::Off),
            1 => Some(Self::Sleeping),
            2 => Some(Self::Starting),
            3 => Some(Self::Running),
            4 => Some(Self::Limited),
            5 => Some(Self::Standby),
            6 => Some(Self::Fault),
            7 => Some(Self::Test),
            8 => Some(Self::Unknown),
            _ => None,
        }
    }
}

/// Role of a meter in the system's energy flows.
#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MeterRole {
    Grid,
    Consumption,
    Production,
    Submeter,
}

impl MeterRole {
    /// Stable wire name of the role.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Grid => "grid",
            Self::Consumption => "consumption",
            Self::Production => "production",
            Self::Submeter => "submeter",
        }
    }

    /// Reads a role from its wire name.
    #[must_use]
    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "grid" => Some(Self::Grid),
            "consumption" => Some(Self::Consumption),
            "production" => Some(Self::Production),
            "submeter" => Some(Self::Submeter),
            _ => None,
        }
    }
}

/// Effective-dated import or export electricity price.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct Tariff {
    pub id: TariffId,
    pub system_id: SystemId,
    pub name: String,
    pub direction: TariffDirection,
    pub price_per_kilowatt_hour: Money,
    pub standing_charge_per_day: Option<Money>,
    pub period: EffectivePeriod,
}

/// Energy-flow direction to which a tariff applies.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TariffDirection {
    Import,
    Export,
}

/// Explicit deterministic calculation policy for missing and net values.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct CalculationSettings {
    pub power: PowerCalculationMode,
    pub net: NetCalculationMode,
    pub derive_interval_energy: bool,
    pub currency: Option<CurrencyCode>,
}

/// Whether power may be derived from energy deltas.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PowerCalculationMode {
    MeasuredOnly,
    DeriveFromEnergy,
}

/// Sign and source semantics for net grid power.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NetCalculationMode {
    Measured,
    ImportPositive,
    ExportPositive,
}

/// Administrator-defined typed extended measurement channel.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct ChannelDefinition {
    pub id: ChannelId,
    pub system_id: SystemId,
    pub stable_key: String,
    pub name: String,
    pub data_type: ChannelDataType,
    pub unit: String,
    pub scale: ChannelScale,
    pub minimum_scaled: Option<i64>,
    pub maximum_scaled: Option<i64>,
    pub display: ChannelDisplay,
    pub lifecycle: ChannelLifecycle,
}

/// Storage value type for an extended channel.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ChannelDataType {
    Integer,
    Decimal,
    Boolean,
}

/// Base-ten exponent applied to a stored extended integer.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(transparent)]
pub struct ChannelScale(i8);

impl ChannelScale {
    /// Creates a bounded base-ten exponent.
    ///
    /// # Errors
    ///
    /// Returns an error outside -9 through +9.
    pub fn new(exponent: i8) -> Result<Self, ValidationError> {
        if (-9..=9).contains(&exponent) {
            Ok(Self(exponent))
        } else {
            Err(ValidationError::new(
                "channel_scale_out_of_range",
                "scale",
                "channel scale must be between -9 and 9",
            ))
        }
    }

    #[must_use]
    pub const fn exponent(self) -> i8 {
        self.0
    }
}

/// Presentation hints that do not change channel semantics.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct ChannelDisplay {
    pub color_token: Option<String>,
    pub chart_by_default: bool,
    pub decimal_places: u8,
}

/// Extended channel lifecycle.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ChannelLifecycle {
    Active,
    Retired { retired_on: Date },
}
