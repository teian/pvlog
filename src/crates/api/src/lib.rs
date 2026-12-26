//! Modern HTTP API adapter for `PVLog`.

#![forbid(unsafe_code)]

use std::time::Duration;

use axum::http::{HeaderName, HeaderValue, Method, header};
use axum::{
    Json, Router, middleware,
    middleware::Next,
    response::Response,
    routing::{any, get},
};
use opentelemetry::KeyValue;
use serde::Serialize;
use tower::limit::ConcurrencyLimitLayer;
use tower_http::{
    compression::CompressionLayer,
    cors::CorsLayer,
    limit::RequestBodyLimitLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    sensitive_headers::SetSensitiveRequestHeadersLayer,
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};
use utoipa::ToSchema;

mod administration;
mod analytics;
mod api_keys;
mod audit;
mod authentication;
mod authorization;
mod channels;
mod connectors;
mod daily_summaries;
mod dashboard;
mod data_sources;
mod device_events;
mod device_schemas;
mod discovery;
mod equipment;
mod equipment_catalog;
mod forecasting;
mod geocoding;
mod history_imports;
mod identities;
mod ingest;
mod insights;
mod inverters;
mod local_password;
mod managed_resources;
mod notifications;
mod passkeys;
mod problem;
mod rbac;
mod readiness;
mod reporting;
mod sessions;
mod setup;
mod sharing;
mod systems;
mod telemetry;
mod user_lifecycle;

pub use administration::{
    AccountSummary, AdministrationApiError, AdministrationApiUseCases, BackupFrequency,
    BackupResult, ConnectionTestResult, EmailEncryption, EmailNotificationSettings,
    RetentionBackupSettings, WeatherFeedSettings, administration_router,
};
pub use analytics::analytics_router;
pub use api_keys::{
    AccountApiKeyError, AccountApiKeyMetadata, AccountApiKeyScope, AccountApiKeyUseCases,
    IssuedAccountApiKey, account_api_keys_router,
};
pub use audit::{AuditApiError, AuditApiUseCases, AuditEventResponse, audit_router};
pub use authentication::{
    RequestAuthenticationError, RequestAuthenticator, RequestPrincipal, session_cookie_token,
    with_request_authentication,
};
pub use authorization::{
    AuthorizedRequest, ModernRequestAuthorizer, RequestAuthorizationError, actor_user_id,
    principal_identity,
};
pub use channels::{
    ChannelAggregateBucket, ChannelAggregateQuery, ChannelAggregateResponse, ChannelApiError,
    ChannelApiUseCases, ChannelBindingInput, ChannelResponse, channels_router,
};
pub use connectors::{
    ConnectorAdminError, ConnectorAdminResponse, ConnectorAdminUseCases, connectors_router,
};
pub use daily_summaries::{
    ComputedSummaryResponse, DailySummaryApiError, DailySummaryApiUseCases, DailyValueResponse,
    SummarySource, SuppliedDeviceSummaryResponse, SuppliedSummaryResponse, daily_summaries_router,
};
pub use dashboard::{
    DashboardAlertResponse, DashboardApiError, DashboardApiUseCases, DashboardIngestionResponse,
    DashboardResponse, DashboardRestriction, dashboard_router,
};
pub use data_sources::{
    CreateDataSourceInput, DataSourceApiError, DataSourceApiUseCases, DataSourceConfiguration,
    DataSourceResponse, IssuedDataSource, RenameDataSourceInput, TestReadingResponse,
    data_sources_router,
};
pub use device_events::{
    DEFAULT_DEVICE_EVENT_LIMIT, DEFAULT_ENERGY_SAMPLE_LIMIT, DeviceEventApiError,
    DeviceEventApiUseCases, DeviceEventDetails, DeviceEventInput, DeviceEventQuery,
    DeviceEventResponse, DeviceEventsAccepted, EnergySampleResponse, MAXIMUM_DEVICE_EVENT_LIMIT,
    MAXIMUM_DEVICE_EVENTS_PER_REQUEST, MAXIMUM_ENERGY_SAMPLE_LIMIT, device_events_router,
};
pub use device_schemas::{
    DeviceSchemaApiError, DeviceSchemaApiUseCases, DeviceSchemaInput, DeviceSchemaListQuery,
    DeviceSchemaListResponse, device_schemas_router,
};
pub use discovery::{
    AdoptProposalInput, AdoptedEquipmentResponse, AdoptedStringInput, AdoptedStringResponse,
    DiscoveryApiError, DiscoveryApiUseCases, DiscoveryProposalResponse, discovery_router,
};
pub use equipment::{
    EquipmentApiError, EquipmentApiUseCases, EquipmentInput, EquipmentResponse, equipment_router,
};
pub use equipment_catalog::{
    CatalogPageResponse, EquipmentCatalogApiError, equipment_catalog_router,
};
pub use forecasting::{
    ForecastApiError, ForecastApiUseCases, ForecastFreshness, ForecastInputCompletenessResponse,
    ForecastLossInput, ForecastProvenanceResponse, ForecastResourceScope, ForecastRunQuery,
    ForecastRunResponse, ForecastSettingsInput, ForecastSettingsResponse, PerformanceMetric,
    PerformancePointResponse, PerformanceQuery, PerformanceSeriesResponse,
    YieldSeriesPointResponse, YieldSeriesQuery, YieldSeriesResolution, YieldSeriesResponse,
    forecasting_router,
};
pub use geocoding::{GeocodingApi, GeocodingError, GeocodingResult, geocoding_router};
pub use history_imports::{
    HistoryImportApiError, HistoryImportApiUseCases, HistoryImportReport, HistoryImportResponse,
    HistoryImportResult, HistoryImportUpload, ImportOverlap, MAXIMUM_IMPORT_FILE_BYTES,
    MAXIMUM_LISTED_REJECTIONS, RejectedImportRow, history_imports_router,
};
pub use identities::{
    IdentityApiError, IdentityApiUseCases, LinkedIdentityResponse, identities_router,
};
pub use ingest::{
    IngestApiError, IngestApiUseCases, IngestCounts, IngestMark, IngestMarks, IngestResponse,
    IngestWriter, ingest_router,
};
pub use insights::{
    BestBucket, InsightApiError, InsightApiUseCases, InsightRange, PreviousPeriod, RangeSummary,
    RevenueSummary, StringContribution, WeatherClassShare, WeatherMonth, insights_router,
};
pub use inverters::{
    InverterApiError, InverterApiUseCases, InverterInput, InverterResponse, InverterTrackerId,
    InverterTrackerInput, InverterTrackerResponse, PvStringInput, PvStringResponse,
    inverters_router,
};
pub use local_password::local_password_router;
pub use managed_resources::managed_resources_router;
pub use notifications::{
    NotificationApiError, NotificationApiUseCases, authorized_notifications_router,
    notifications_router,
};
pub use passkeys::{
    AuthPreferenceResponse, PasskeyApiError, PasskeyApiUseCases, PasskeyResponse, passkey_response,
    passkeys_router,
};
pub use problem::Problem;
pub use rbac::{
    AssignmentPrincipalType, RbacApiError, RbacApiUseCases, RoleAssignmentInput,
    RoleAssignmentResponse, RoleInput, RoleResponse, rbac_router,
};
pub use readiness::{ReadinessError, ReadinessResponse, ReadinessUseCases, readiness_router};
pub use reporting::{
    MonthlyProductionResponse, ReportingApiError, ReportingApiUseCases, SeasonProductionResponse,
    SeasonalMonthResponse, SeasonalResponse, StatisticsResponse, SystemOverviewResponse,
    WeatherForecastPointResponse, WeatherForecastResponse, YearlyProductionResponse,
    reporting_router,
};
pub use sessions::{
    SessionApiError, SessionBootstrap, SessionBootstrapUseCases, SessionConnector, SessionUser,
    sessions_router,
};
pub use setup::{
    DataState, FirstDataResponse, SetupApiError, SetupApiUseCases, SetupStatusResponse,
    VerifiedReading, setup_router,
};
pub use sharing::{
    PublicDirectoryEntry, PublicSystem, SharingApiError, SharingApiUseCases, SharingInput,
    SharingState, sharing_router,
};
pub use systems::{systems_router, systems_router_with_equipment};
pub use telemetry::telemetry_router;
pub use user_lifecycle::user_lifecycle_router;

/// Creates the versioned HTTP application.
pub fn router(version: &'static str) -> Router {
    let request_id = HeaderName::from_static("x-request-id");
    Router::new()
        .route(
            "/api/v1/health/live",
            get(move || async move {
                Json(HealthStatus {
                    status: "ok",
                    version,
                })
            }),
        )
        .route(
            "/api/v1/health/version",
            get(move || async move {
                Json(HealthStatus {
                    status: "ok",
                    version,
                })
            }),
        )
        .route("/api/v1", any(problem::not_found))
        .route("/api/v1/{*path}", any(problem::not_found))
        .layer(middleware::from_fn(problem::negotiate))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
            ),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(
            CorsLayer::new()
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::PATCH,
                    Method::DELETE,
                ])
                .allow_headers([
                    header::AUTHORIZATION,
                    header::CONTENT_TYPE,
                    HeaderName::from_static("x-csrf-token"),
                ]),
        )
        .layer(RequestBodyLimitLayer::new(1024 * 1024))
        .layer(ConcurrencyLimitLayer::new(256))
        .layer(TimeoutLayer::with_status_code(
            axum::http::StatusCode::REQUEST_TIMEOUT,
            Duration::from_secs(30),
        ))
        .layer(CompressionLayer::new())
        .layer(middleware::from_fn(record_http_metrics))
        .layer(SetSensitiveRequestHeadersLayer::new([
            header::AUTHORIZATION,
            header::COOKIE,
        ]))
        .layer(TraceLayer::new_for_http().make_span_with(
            |request: &axum::http::Request<axum::body::Body>| {
                let request_id = request
                    .headers()
                    .get("x-request-id")
                    .and_then(|value| value.to_str().ok())
                    .unwrap_or("missing");
                tracing::info_span!(
                    "http.request",
                    method = %request.method(),
                    route = %normalized_http_route(request.uri().path()),
                    request_id
                )
            },
        ))
        .layer(PropagateRequestIdLayer::new(request_id.clone()))
        .layer(SetRequestIdLayer::new(request_id, MakeRequestUuid))
}

/// Normalizes identifier-bearing ingestion paths before observability.
#[must_use]
pub fn normalized_http_route(path: &str) -> String {
    let segments = path.split('/').collect::<Vec<_>>();
    match segments.as_slice() {
        ["", "api", "v1", "systems", _, "observations"] => {
            "/api/v1/systems/{system_id}/observations".to_owned()
        }
        ["", "api", "v1", "systems", _, "observations", "batch"] => {
            "/api/v1/systems/{system_id}/observations/batch".to_owned()
        }
        _ => path.to_owned(),
    }
}

async fn record_http_metrics(
    request: axum::http::Request<axum::body::Body>,
    next: Next,
) -> Response {
    let method = request.method().to_string();
    let started = std::time::Instant::now();
    let response = next.run(request).await;
    let meter = opentelemetry::global::meter("pvlog-http");
    let attributes = [
        KeyValue::new("http.request.method", method),
        KeyValue::new(
            "http.response.status_code",
            i64::from(response.status().as_u16()),
        ),
    ];
    meter
        .u64_counter("http.server.request.count")
        .build()
        .add(1, &attributes);
    meter
        .f64_histogram("http.server.request.duration")
        .with_unit("s")
        .build()
        .record(started.elapsed().as_secs_f64(), &attributes);
    response
}

/// Successful process liveness response.
#[derive(Debug, Serialize, ToSchema)]
pub struct HealthStatus {
    /// Stable machine-readable status.
    pub status: &'static str,
    /// Running application version.
    pub version: &'static str,
}
