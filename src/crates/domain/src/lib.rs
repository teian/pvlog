//! Provider- and persistence-neutral `PVLog` domain types and policies.

#![forbid(unsafe_code)]

mod device_schema;
mod equipment_catalog;
mod forecasting;
mod identifiers;
mod identity;
mod measurements;
mod operations;
mod rbac;
mod shared;
mod systems;
mod telemetry;
mod time;
mod validation;
mod yield_model;

pub use device_schema::{
    DeviceSchema, DeviceSchemaAttributes, DeviceSchemaId, DeviceSchemaKind, DeviceSchemaMapping,
    DeviceSchemaSource, DeviceSchemaStatusLabel, DeviceSchemaViolation,
    MAXIMUM_DEVICE_SCHEMA_ALIASES, MAXIMUM_DEVICE_SCHEMA_DESCRIPTION_CHARACTERS,
    MAXIMUM_DEVICE_SCHEMA_ID_CHARACTERS, MAXIMUM_DEVICE_SCHEMA_KEY_CHARACTERS,
    MAXIMUM_DEVICE_SCHEMA_MAPPINGS, MAXIMUM_DEVICE_SCHEMA_NAME_CHARACTERS,
    MAXIMUM_DEVICE_SCHEMA_STATUS_LABELS, MAXIMUM_DEVICE_SCHEMA_UNIT_CHARACTERS, identity_contains,
    normalize_device_identity, schema_match_score, valid_device_schema_id, validate_device_schema,
};
pub use equipment_catalog::{
    CatalogEntryId, CatalogProvenance, CatalogRevision, CoolingMethod, DimensionsMillimetres,
    EquipmentTemplateReference, EquipmentValueProvenance, InverterAcSpecification,
    InverterCatalogEntry, InverterDcSpecification, InverterOperationalSpecification,
    InverterSpecificationSnapshot, InverterTopology, MpptInputSpecification,
    PvStringModuleComposition, SolarCellTechnology, SolarModuleCatalogEntry,
    SolarModuleSpecification, SolarModuleSpecificationSnapshot, TemperatureRange,
};
pub use forecasting::{
    CalculationBasis, EffectiveInverterCapacity, EffectiveStringCapacity, EffectiveSystemCapacity,
    EstimateRange, ForecastCompleteness, ForecastCompletenessReason, ForecastConfigurationDigest,
    ForecastDigestError, ForecastInputSnapshot, ForecastLossFactors, ForecastSettings,
    ForecastSettingsId, GeographicPoint, IrradiancePoint, MetresPerSecondMilli, ModelVersion,
    NormalizedWeatherPoint, NormalizedWeatherRun, SpatialCoverage, UnsignedBasisPoints,
    WattsPerSquareMetre, WeatherDataKind, WeatherDataProvenance, WeatherDataRunId,
    WeatherRunValidationError, YieldCalculationResult, YieldCalculationRunId, YieldResultId,
    YieldScope,
};
pub use identifiers::{
    AccountId, AlertEventId, AlertRuleId, ApiCredentialId, AuditEventId, ChannelId, ConnectorId,
    CorrectionId, DataSourceId, EquipmentId, ExportId, ExternalIdentityId, IdentifierError,
    ImportId, InverterId, JobId, MembershipId, ObservationId, PasswordRecoveryId, ProviderId,
    RequestId, RoleAssignmentId, RoleId, SegmentId, SessionId, StringId, SystemId, TariffId,
    UserId, UserInvitationId, WebhookDeliveryId, WebhookSubscriptionId,
};
pub use identity::{
    Account, AccountStatus, ApiCredential, ApiScope, AuditEvent, AuditOutcome, BuiltInRole,
    CredentialDigest, ExternalIdentity, ExternalProfile, LocalUser, Membership, MembershipStatus,
    PasswordHash, PasswordState, Permission, PrincipalId, QuotaPolicy, RecoveryState, Role,
    RoleAssignment, RoleKind, RoleScope, Session, SessionState, StorageRoutingState, UserStatus,
};
pub use measurements::{
    BasisPoints, MilliDegreesCelsius, MilliVolts, QualityFlags, WattHours, Watts,
};
pub use operations::{
    AlertEvent, AlertEventState, AlertKind, AlertRule, AlertSchedule, DeliveryAttempt,
    ExportFormat, ExportRequest, ExportState, ImportRequest, ImportState, Job, JobKind, JobState,
    Provider, ProviderCapability, ProviderState, WebhookDelivery, WebhookDeliveryState,
    WebhookEventType, WebhookSubscription, WebhookSubscriptionState,
};
pub use rbac::{AccessDecision, AccessDenial, AccessRequest, RbacEvaluator, built_in_permissions};
pub use shared::{CurrencyCode, Money, Visibility};
pub use systems::{
    CalculationSettings, CapacityPeriod, ChannelDataType, ChannelDefinition, ChannelDisplay,
    ChannelLifecycle, ChannelScale, DeviceKind, EffectivePeriod, Equipment, EquipmentKind,
    GeographicPrecision, Inverter, MeterRole, NetCalculationMode, OperatingState,
    PowerCalculationMode, PvString, PvSystem, StringShading, SystemLifecycle, SystemPrivacy,
    TEMPERATURE_COEFFICIENT_PPM_RANGE, Tariff, TariffDirection,
};
pub use telemetry::{
    AggregateValue, ArchivedSegment, BatteryFlowState, BatteryReading, CanonicalObservation,
    Correction, Coverage, CoverageGap, CoverageGapReason, EnergyReading, ExtendedValue, GridFlow,
    IdempotencyIdentity, MeasurementValues, NetPositiveDirection, ObservationSource,
    ObservationSourceKind, Rollup, RollupResolution, RollupValues, SegmentCompression,
    SegmentEncoding, TimeRange,
};
pub use time::{IanaTimezone, UtcTimestamp};
pub use validation::ValidationError;
pub use yield_model::{
    ActualEnergySample, InverterYieldEstimate, PerformanceComparison, PerformanceKind,
    SolarPosition, StringDcEstimate, StringDcInput, StringYieldContribution, SurfaceOrientation,
    SystemYieldEstimate, YIELD_MODEL_V1_IDENTIFIER, YIELD_MODEL_V1_REVISION, YieldModelError,
    aggregate_inverter_yield, aggregate_system_yield, calculate_string_dc,
    compare_actual_to_modeled, integrate_interval_energy, plane_of_array_irradiance,
    solar_position,
};
