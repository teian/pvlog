//! `PVLog` application use cases and ports.

#![forbid(unsafe_code)]

mod alert_evaluator;
mod alert_rules;
mod analytics_api;
mod api_token;
mod authorization_boundary;
mod batch_ingestion;
mod browser_session;
mod channel_values;
mod daily_values;
mod data_quality;
mod data_sources;
mod device_identity;
mod device_schemas;
mod equipment_catalog;
mod equipment_configuration;
mod identity_linking;
mod import_export;
mod ingest;
mod ingestion_admission;
mod ingestion_counters;
mod ingestion_normalization;
mod ingestion_validation;
mod local_password;
mod managed_resource;
mod modern_telemetry;
mod oauth2_connector;
mod observation_correction;
mod oidc;
mod pagination;
mod passkey;
mod ports;
mod provider_data;
mod pvoutput_import;
mod query_planner;
mod rate_limit;
mod rbac_management;
mod series_query;
mod setup_status;
mod statistics;
mod system_configuration;
mod system_lifecycle;
mod timezone_by_country;
mod user_lifecycle;
mod weather_adapter;
mod webhook_delivery;
mod webhook_security;
mod webhooks;

pub use alert_evaluator::{
    AlertEvaluationState, AlertEvaluator, AlertEvaluatorError, AlertEvaluatorMetrics,
    AlertEvaluatorRepository, AlertTransition,
};
pub use alert_rules::{
    AlertEvaluation, AlertMetrics, AlertRuleRepository, AlertRuleService, AlertRuleServiceError,
    CreateAlertRule, UpdateAlertRule, evaluate_alert,
};
pub use analytics_api::{
    AnalysisExportFormat, AnalysisExportRequest, AnalysisExportResult,
    ModeledAnalysisExportMetadata, ModeledAnalysisExportSelection, ModernAnalyticsError,
    ModernAnalyticsUseCases, QualityReview, QualityReviewObservation,
};
pub use api_token::{ApiToken, ApiTokenError, ApiTokenRecord, ApiTokenRepository, ApiTokenService};
pub use authorization_boundary::{
    AuthorizationBoundary, AuthorizationBoundaryError, AuthorizationBoundaryPorts,
    AuthorizedAccountRoute, ProtectedAccountRequest, ProtectedSystemRequest,
};
pub use batch_ingestion::{
    BatchIngestionError, BatchIngestionMode, BatchIngestionRepository, BatchIngestionResult,
    BatchIngestionService, BatchItemOutcome, BatchItemStatus,
};
pub use browser_session::{
    BrowserSession, BrowserSessionError, BrowserSessionPolicy, BrowserSessionRecord,
    BrowserSessionRepository, BrowserSessionService, BrowserSessionUseCases, SessionCookie,
    session_csrf_matches,
};
pub use channel_values::{
    ChannelAggregation, ChannelReading, ChannelTyping, ChannelValueError, ChannelValueType,
    DEVICE_CHANNEL_KEYS, DEVICE_STATUS_LABELS, DecimalValue, DeviceChannel, DeviceChannelKey,
    DeviceChannelKind, DeviceChannelTarget, FRONIUS_CHANNEL_KEYS, FRONIUS_STATUS_LABELS,
    GRID_RELAY_LABELS, MAXIMUM_CHANNEL_SCALE, RejectedChannel, SBFSPOT_CHANNEL_KEYS,
    SMALOG_CHANNEL_KEYS, StatusCodeLabel, channel_typing_for, device_channel,
    resolved_channel_name, scaled_channel_value, status_code_label, status_code_label_for_profile,
};
pub use daily_values::{
    ComputedDay, DayBasis, DayEnergy, IMPORT_BANDS, MAXIMUM_WEATHER_CONDITION_CHARACTERS,
    SUFFICIENT_DAILY_COVERAGE_BASIS_POINTS, SuppliedDailySummary, SuppliedDay, effective_day,
};
pub use data_quality::{
    DataQualityError, DataQualityIssue, DataQualityKind, DataQualityPolicy, QualitySample,
    RejectedIngestion, detect_data_quality,
};
pub use data_sources::{
    ConfigurationSnippet, ConnectionState, SOURCE_PROFILES, STALE_AFTER_INTERVALS, SourceProfile,
    connection_state, render_configuration, source_profile,
};
pub use device_identity::{
    InvalidReportedDevice, MAXIMUM_DEVICE_ID_CHARACTERS, MAXIMUM_DEVICE_TEXT_CHARACTERS,
    MAXIMUM_REPORTED_DEVICES, MAXIMUM_STATE_OF_CHARGE_PERMILLE, ReportedDevice,
    device_states_of_charge_in_range, system_state_of_charge_basis_points,
    validate_reported_devices,
};
pub use device_schemas::{
    DeviceSchemaPage, DeviceSchemaQuery, DeviceSchemaRegistry, DeviceSchemaRegistryError,
    find_matching_schema, mapped_device_readings, mapped_status_state,
    merge_and_page_device_schemas, schema_declares_channel, schema_mapping_for_key,
    schema_mapping_for_target_key, state_key_for_status_key, validate_device_schema_with_scheme,
};
pub use equipment_catalog::{
    EquipmentCatalog, EquipmentCatalogError, EquipmentCatalogPage, EquipmentCatalogQuery,
};
pub use equipment_configuration::{
    EquipmentConfigurationError, confirm_inverter_snapshot, confirm_module_snapshot,
    confirm_string_composition, prefill_inverter_from_catalog, prefill_module_from_catalog,
};
pub use identity_linking::{
    ExternalIdentityLinkingError, ExternalIdentityLinkingRepository,
    ExternalIdentityLinkingService, ExternalIdentityLinkingUseCases, ExternalLoginOutcome,
    ExternalLoginPolicy, LinkExternalIdentity, LinkedIdentityRecord, UnlinkExternalIdentity,
};
pub use import_export::{
    ExportJobResource, ImportExportError, ImportExportRepository, ImportExportService, ImportPlan,
    ImportValidationIssue,
};
pub use ingest::{
    DerivedGeneration, DeviceTotals, INGEST_CONTENT_ENCODINGS, INGEST_SCHEMA_VERSION,
    IngestAcTotal, IngestBattery, IngestCapabilities, IngestDailySummary, IngestDevice,
    IngestDeviceRating, IngestDeviceValues, IngestEnergySample, IngestEvent, IngestExtraValue,
    IngestLimits, IngestMeasurement, IngestPhase, IngestRejection, IngestRequest,
    IngestRequestProblem, IngestSource, IngestStatus, IngestSystemValues, IngestTracker,
    LifetimeCounters, MAXIMUM_INGEST_BODY_BYTES, MAXIMUM_INGEST_DAILY_SUMMARIES,
    MAXIMUM_INGEST_DECODED_BYTES, MAXIMUM_INGEST_DEVICES, MAXIMUM_INGEST_ENERGY_SAMPLES,
    MAXIMUM_INGEST_EVENTS, MAXIMUM_INGEST_EXTRA_VALUES, MAXIMUM_INGEST_MEASUREMENTS,
    SystemCounters, check_ingest_request, derive_consumption, derive_generation,
    derive_grid_export, derive_grid_import, device_channel_readings, device_totals,
    ingest_capabilities, is_generation_lifetime_key, is_meter_consumption_key, is_meter_export_key,
    is_meter_import_key, is_meter_role_key, read_generation_counter, unknown_ingest_member,
    validate_ingest_request,
};
pub use ingestion_admission::{
    IngestionAdmission, IngestionAdmissionError, IngestionAdmissionMetrics, IngestionPermit,
};
pub use ingestion_counters::{CounterBaseline, CounterStep, counter_step, derive_counter_energy};
pub use ingestion_normalization::{
    EnergyInput, EnergyUnit, IngestionNormalizationError, MAXIMUM_MESSAGE_CHARACTERS,
    NormalizeObservation, ObservationSupplements, PowerUnit, normalize_observation,
};
pub use ingestion_validation::{
    IngestionValidationError, IngestionValidationPolicy, validate_observation,
};
pub use local_password::{
    Argon2CredentialConfig, Argon2CredentialService, AuthenticatePassword, AuthenticationOutcome,
    ChangePassword, CommonPasswordHook, DiscardingRecoveryNotifier, LocalCredentialRecord,
    LocalCredentialRepository, LocalPasswordPolicy, LocalPasswordService, LocalPasswordUseCases,
    PasswordPolicyError, PasswordPolicyHook, PasswordRecoveryNotifier, PasswordRecoveryRecord,
    PasswordServiceError, SetInitialPassword,
};
pub use managed_resource::{
    CreateManagedResource, ManagedResource, ManagedResourceError, ManagedResourceKind,
    ManagedResourceService, ModernApiActor,
};
pub use modern_telemetry::{IngestedObservation, ModernTelemetryError, ModernTelemetryUseCases};
pub use oauth2_connector::{
    EncryptedProviderToken, OAuth2AuthorizationRequest, OAuth2ClaimMappings,
    OAuth2ClientAuthMethod, OAuth2ConnectorSettings, OAuth2ProtocolClient, OAuth2ProtocolError,
    OAuth2UserInfo, ProtectedOAuth2Tokens, ProviderTokenKind, TokenCipher, TokenCipherConfigError,
    XChaCha20Poly1305TokenCipher,
};
pub use observation_correction::{
    CorrectObservation, CorrectionRepository, CorrectionService, ObservationCorrectionError,
    VersionedObservation,
};
pub use oidc::{
    OidcAuthorizationRequest, OidcConnectorSettings, OidcProtocolClient, OidcProtocolError,
};
pub use pagination::{CursorPosition, PageCursorCodec, PaginationError};
pub use passkey::{
    AuthPreference, AuthenticatePasskeyInput, PasskeyError, PasskeyLoginOptions, PasskeyRecord,
    PasskeyRepository, PasskeyService, PasskeyUseCases, RegisterPasskeyInput,
};
pub use ports::{
    AuthorizationRequest, Clock, CredentialService, EntityRepository, IdentityClaims,
    IdentityService, InsolationPoint, InsolationProvider, JobQueue, PortError, SecretResolver,
    SupplyPoint, SupplyProvider, Transaction, UnitOfWork, WeatherDataProvider, WeatherDataRequest,
    WebhookRequest, WebhookResponse, WebhookSender,
};
pub use provider_data::{
    CircuitBreaker, CircuitBreakerPolicy, CircuitState, ConfiguredExternalDataAdapter,
    ConfiguredExternalDataService, ExternalDataCacheEntry, ExternalDataCacheKey,
    ExternalDataCacheRepository, ExternalDataConfiguration, ExternalDataFreshness,
    ExternalDataKind, ExternalDataLicense, ExternalDataProvenance, ExternalDataRequest,
    ExternalDataResult, ProviderConfigurationError,
};
pub use pvoutput_import::{
    PvOutputDay, PvOutputFile, PvOutputFileError, PvOutputFileKind, PvOutputRejection,
    PvOutputStatus, parse_pvoutput_export,
};
pub use query_planner::{
    QueryPlan, QueryPlanError, QueryPlanRequest, QueryResolution, QuerySource, RawSources,
    RequestedResolution, SeriesField, plan_query,
};
pub use rate_limit::{
    PrincipalQuota, RateLimitDecision, RateLimitError, RateLimitMetadata, RateLimitRepository,
    RateLimitService,
};
pub use rbac_management::{
    AssignRole, CreateCustomRole, RbacManagementError, RbacRepository, RbacRoleRecord,
    RoleManagementService, UpdateCustomRole, built_in_account_roles,
};
pub use series_query::{
    GapKind, PlannedSeries, SeriesGap, SeriesPoint, SeriesQueryError, SeriesQueryRepository,
    SeriesQueryRepositoryError, SeriesQueryResult, SeriesQueryService, SeriesUnit,
};
pub use setup_status::{SetupFacts, SetupItem, SetupItemKey, SetupItemState, setup_status};
pub use statistics::{
    EnergyStatistics, StatisticsBucket, StatisticsError, StatisticsPeriod, calculate_statistics,
};
pub use system_configuration::{
    SystemConfigurationError, SystemConfigurationRepository, SystemConfigurationService,
};
pub use system_lifecycle::{
    CapacitySource, CreateSystem, DEFAULT_STATUS_INTERVAL_SECONDS, STATUS_INTERVAL_SECONDS_RANGE,
    SystemDetails, SystemLifecycleError, SystemLifecycleRecord, SystemLifecycleRepository,
    SystemLifecycleService, SystemLifecycleUseCases, UpdateSystem,
};
pub use timezone_by_country::timezone_for_country;
pub use user_lifecycle::{
    AcceptInvitation, AdminUserActor, CreateLocalUser, InvitationRecord, InvitationResult,
    InviteLocalUser, LifecycleCreateOutcome, LifecycleUserRecord, LocalUserPolicy,
    PublicLifecycleOutcome, RegisterLocalUser, UserLifecycleError, UserLifecycleRepository,
    UserLifecycleService, UserLifecycleUseCases,
};
pub use weather_adapter::{AdministratorWeatherJsonAdapter, WeatherJsonTransport};
pub use webhook_delivery::{
    DeliveryMetrics, DeliveryRepository, DeliveryService, DeliveryServiceError, DeliveryWorkItem,
    JitterSource,
};
pub use webhook_security::{
    ResolvedWebhookResponse, SafeWebhookSender, WebhookDnsResolver, WebhookHttpTransport,
    WebhookNetworkPolicy, WebhookSecurityError,
};
pub use webhooks::{
    CreateWebhookSubscription, PendingWebhookVerification, RotateWebhookSecret, SignedWebhookEvent,
    StoredWebhookSubscription, WebhookEventEnvelope, WebhookReplayPolicy, WebhookService,
    WebhookServiceError, WebhookSubscriptionRepository, sign_webhook_event,
};
