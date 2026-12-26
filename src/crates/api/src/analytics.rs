use crate::{
    ModernRequestAuthorizer, RequestAuthorizationError, RequestPrincipal, principal_identity,
};
use axum::{
    Extension, Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use pvlog_application::{
    AnalysisExportFormat, AnalysisExportRequest, AnalysisExportResult,
    ModeledAnalysisExportMetadata, ModeledAnalysisExportSelection, ModernAnalyticsError,
    ModernAnalyticsUseCases, QueryPlanRequest, QueryResolution, RequestedResolution, SeriesField,
    StatisticsPeriod,
};
use pvlog_domain::{ApiScope, Permission, SystemId, UserId, WeatherDataRunId};
use serde::Deserialize;
use std::{collections::BTreeSet, sync::Arc};

#[derive(Clone)]
struct AnalyticsState {
    service: Arc<dyn ModernAnalyticsUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
}

/// Builds the router for the series, statistics, data-quality and analysis-export routes.
pub fn analytics_router(
    service: Arc<dyn ModernAnalyticsUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
) -> Router {
    Router::new()
        .route("/api/v1/systems/{system_id}/series", get(time_series))
        .route("/api/v1/systems/{system_id}/statistics", get(statistics))
        .route(
            "/api/v1/systems/{system_id}/data-quality",
            get(data_quality),
        )
        .route(
            "/api/v1/systems/{system_id}/data-quality/review",
            get(quality_review),
        )
        .route("/api/v1/systems/{system_id}/analysis-exports", post(export))
        .with_state(AnalyticsState {
            service,
            authorizer,
        })
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SeriesParameters {
    start_epoch_millis: i64,
    end_epoch_millis: i64,
    fields: String,
    resolution: Option<String>,
    timezone: Option<String>,
    maximum_points: Option<u32>,
    expected_interval_millis: Option<u64>,
    hot_data_start_epoch_millis: Option<i64>,
    /// `system` (default), `inverter`, or `string`.
    scope: Option<String>,
    scope_id: Option<uuid::Uuid>,
}

#[derive(Deserialize)]
struct StatisticsParameters {
    period: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RangeParameters {
    start_epoch_millis: i64,
    end_epoch_millis: i64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportBody {
    start_epoch_millis: i64,
    end_epoch_millis: i64,
    fields: Vec<String>,
    resolution: Option<String>,
    timezone: Option<String>,
    maximum_points: Option<u32>,
    format: String,
    scope: Option<String>,
    scope_id: Option<uuid::Uuid>,
    asynchronous: Option<bool>,
    weather_run_id: Option<WeatherDataRunId>,
    include_partial: Option<bool>,
}

async fn time_series(
    State(state): State<AnalyticsState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Query(parameters): Query<SeriesParameters>,
) -> Result<Response, AnalyticsApiError> {
    let request = query_request(parameters)?;
    Ok(Json(
        state
            .service
            .time_series(
                authorize(&state, principal.as_ref(), system_id).await?,
                system_id,
                request,
            )
            .await?,
    )
    .into_response())
}

async fn statistics(
    State(state): State<AnalyticsState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Query(parameters): Query<StatisticsParameters>,
) -> Result<Response, AnalyticsApiError> {
    let period = parse_period(&parameters.period)?;
    Ok(Json(
        state
            .service
            .statistics(
                authorize(&state, principal.as_ref(), system_id).await?,
                system_id,
                period,
            )
            .await?,
    )
    .into_response())
}

async fn data_quality(
    State(state): State<AnalyticsState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Query(parameters): Query<RangeParameters>,
) -> Result<Response, AnalyticsApiError> {
    if parameters.end_epoch_millis <= parameters.start_epoch_millis {
        return Err(AnalyticsApiError::Invalid);
    }
    Ok(Json(
        state
            .service
            .data_quality(
                authorize(&state, principal.as_ref(), system_id).await?,
                system_id,
                parameters.start_epoch_millis,
                parameters.end_epoch_millis,
            )
            .await?,
    )
    .into_response())
}

async fn quality_review(
    State(state): State<AnalyticsState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Query(parameters): Query<RangeParameters>,
) -> Result<Response, AnalyticsApiError> {
    if !parameters
        .end_epoch_millis
        .checked_sub(parameters.start_epoch_millis)
        .is_some_and(|duration| (1..=31 * 86_400_000).contains(&duration))
    {
        return Err(AnalyticsApiError::Invalid);
    }
    Ok(Json(
        state
            .service
            .quality_review(
                authorize(&state, principal.as_ref(), system_id).await?,
                system_id,
                parameters.start_epoch_millis,
                parameters.end_epoch_millis,
            )
            .await?,
    )
    .into_response())
}

async fn export(
    State(state): State<AnalyticsState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Json(body): Json<ExportBody>,
) -> Result<Response, AnalyticsApiError> {
    let format = match body.format.as_str() {
        "csv" => AnalysisExportFormat::Csv,
        "json" => AnalysisExportFormat::Json,
        _ => return Err(AnalyticsApiError::Invalid),
    };
    let modeled_selection = modeled_selection(&body);
    let parameters = SeriesParameters {
        start_epoch_millis: body.start_epoch_millis,
        end_epoch_millis: body.end_epoch_millis,
        fields: body.fields.join(","),
        resolution: body.resolution,
        timezone: body.timezone,
        maximum_points: body.maximum_points,
        expected_interval_millis: None,
        hot_data_start_epoch_millis: None,
        scope: body.scope,
        scope_id: body.scope_id,
    };
    match state
        .service
        .export(AnalysisExportRequest {
            system_id,
            actor: authorize(&state, principal.as_ref(), system_id).await?,
            query: query_request(parameters)?,
            format,
            asynchronous: body.asynchronous.unwrap_or(false),
            modeled_selection,
        })
        .await?
    {
        AnalysisExportResult::Ready {
            content_type,
            filename,
            bytes,
            modeled_metadata,
        } => download_response(&content_type, &filename, bytes, modeled_metadata.as_deref()),
        AnalysisExportResult::Queued { job_id } => Ok((
            StatusCode::ACCEPTED,
            Json(serde_json::json!({ "jobId": job_id })),
        )
            .into_response()),
    }
}

fn query_request(parameters: SeriesParameters) -> Result<QueryPlanRequest, AnalyticsApiError> {
    let fields = parameters
        .fields
        .split(',')
        .map(str::trim)
        .filter(|field| !field.is_empty())
        .map(parse_field)
        .collect::<Result<BTreeSet<_>, _>>()?;
    Ok(QueryPlanRequest {
        start_epoch_millis: parameters.start_epoch_millis,
        end_epoch_millis: parameters.end_epoch_millis,
        requested_resolution: parameters
            .resolution
            .as_deref()
            .map_or(Ok(RequestedResolution::Auto), parse_resolution)?,
        fields,
        timezone: parameters.timezone.unwrap_or_else(|| "UTC".to_owned()),
        maximum_points: parameters.maximum_points.unwrap_or(2_000).min(10_000),
        expected_raw_interval_millis: parameters.expected_interval_millis.unwrap_or(300_000),
        hot_data_start_epoch_millis: parameters.hot_data_start_epoch_millis.unwrap_or(i64::MIN),
        scope: parameters.scope,
        scope_id: parameters.scope_id,
        available_rollups: BTreeSet::from([
            QueryResolution::FifteenMinutes,
            QueryResolution::Hourly,
            QueryResolution::Daily,
            QueryResolution::Monthly,
            QueryResolution::Yearly,
        ]),
    })
}

fn parse_field(value: &str) -> Result<SeriesField, AnalyticsApiError> {
    match value {
        "generation_power" => Ok(SeriesField::GenerationPower),
        "generation_energy" => Ok(SeriesField::GenerationEnergy),
        "forecast_power" => Ok(SeriesField::ForecastPower),
        "forecast_energy" => Ok(SeriesField::ForecastEnergy),
        "expected_energy" => Ok(SeriesField::ExpectedEnergy),
        "generation_performance" => Ok(SeriesField::GenerationPerformance),
        "forecast_realization" => Ok(SeriesField::ForecastRealization),
        "consumption_power" => Ok(SeriesField::ConsumptionPower),
        "consumption_energy" => Ok(SeriesField::ConsumptionEnergy),
        "grid_power" => Ok(SeriesField::GridPower),
        "battery_power" => Ok(SeriesField::BatteryPower),
        "battery_state_of_charge" => Ok(SeriesField::BatteryStateOfCharge),
        "temperature" => Ok(SeriesField::Temperature),
        "extended" => Ok(SeriesField::Extended),
        "provenance" => Ok(SeriesField::Provenance),
        _ => Err(AnalyticsApiError::Invalid),
    }
}

fn parse_resolution(value: &str) -> Result<RequestedResolution, AnalyticsApiError> {
    match value {
        "auto" => Ok(RequestedResolution::Auto),
        "raw" => Ok(RequestedResolution::Raw),
        "15m" => Ok(RequestedResolution::FifteenMinutes),
        "hour" => Ok(RequestedResolution::Hourly),
        "day" => Ok(RequestedResolution::Daily),
        "month" => Ok(RequestedResolution::Monthly),
        "year" => Ok(RequestedResolution::Yearly),
        _ => Err(AnalyticsApiError::Invalid),
    }
}

fn parse_period(value: &str) -> Result<StatisticsPeriod, AnalyticsApiError> {
    match value {
        "day" => Ok(StatisticsPeriod::Daily),
        "month" => Ok(StatisticsPeriod::Monthly),
        "year" => Ok(StatisticsPeriod::Yearly),
        "lifetime" => Ok(StatisticsPeriod::Lifetime),
        _ => Err(AnalyticsApiError::Invalid),
    }
}

/// Browser sessions act as their user; account API keys act as their owner but
/// only with the telemetry-read scope and RBAC permission on the addressed system.
async fn authorize(
    state: &AnalyticsState,
    principal: Option<&Extension<RequestPrincipal>>,
    system_id: SystemId,
) -> Result<UserId, AnalyticsApiError> {
    match principal.map(|Extension(principal)| principal) {
        Some(RequestPrincipal::User(user_id)) => Ok(*user_id),
        Some(credential @ RequestPrincipal::ApiCredential { scopes, .. }) => {
            if !scopes.contains(&ApiScope::TelemetryRead) {
                return Err(AnalyticsApiError::Forbidden);
            }
            let identity = principal_identity(credential)?;
            let authorized = state
                .authorizer
                .authorize_system(
                    identity,
                    system_id,
                    Permission::TelemetryRead,
                    "analytics.read",
                )
                .await?;
            Ok(authorized.actor_user_id)
        }
        None => Err(AnalyticsApiError::Forbidden),
    }
}

fn download_response(
    content_type: &str,
    filename: &str,
    bytes: Vec<u8>,
    modeled_metadata: Option<&ModeledAnalysisExportMetadata>,
) -> Result<Response, AnalyticsApiError> {
    let mut response = Response::new(Body::from(bytes));
    *response.status_mut() = StatusCode::OK;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(content_type).map_err(|_| AnalyticsApiError::Invalid)?,
    );
    response.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            .map_err(|_| AnalyticsApiError::Invalid)?,
    );
    if let Some(metadata) = modeled_metadata {
        insert_modeled_export_headers(response.headers_mut(), metadata);
    }
    Ok(response)
}

fn modeled_selection(body: &ExportBody) -> Option<ModeledAnalysisExportSelection> {
    let has_modeled_field = body.fields.iter().any(|field| {
        matches!(
            field.as_str(),
            "forecast_power"
                | "forecast_energy"
                | "expected_energy"
                | "generation_performance"
                | "forecast_realization"
        )
    });
    has_modeled_field.then_some(ModeledAnalysisExportSelection {
        weather_run_id: body.weather_run_id,
        include_partial: body.include_partial.unwrap_or(false),
    })
}

fn insert_modeled_export_headers(
    headers: &mut axum::http::HeaderMap,
    metadata: &ModeledAnalysisExportMetadata,
) {
    for (name, value) in [
        (
            "x-pvlog-weather-run-id",
            metadata.weather_run_id.to_string(),
        ),
        (
            "x-pvlog-calculation-run-id",
            metadata.calculation_run_id.to_string(),
        ),
        (
            "x-pvlog-model-version",
            format!("{}@{}", metadata.model_identifier, metadata.model_revision),
        ),
        (
            "x-pvlog-coverage-basis-points",
            metadata.coverage_basis_points.to_string(),
        ),
        (
            "x-pvlog-uncertainty-available",
            metadata.uncertainty_available.to_string(),
        ),
        (
            "x-pvlog-interval-semantics",
            metadata.interval_semantics.clone(),
        ),
        (
            "x-pvlog-provider-attribution",
            metadata.provider_attribution.clone(),
        ),
    ] {
        if let (Ok(name), Ok(value)) = (
            axum::http::HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(&value),
        ) {
            headers.insert(name, value);
        }
    }
}

enum AnalyticsApiError {
    Invalid,
    Forbidden,
    Domain(ModernAnalyticsError),
}

impl From<RequestAuthorizationError> for AnalyticsApiError {
    /// Maps any request authorization failure to a forbidden response.
    fn from(_: RequestAuthorizationError) -> Self {
        Self::Forbidden
    }
}

impl From<ModernAnalyticsError> for AnalyticsApiError {
    fn from(value: ModernAnalyticsError) -> Self {
        Self::Domain(value)
    }
}

impl IntoResponse for AnalyticsApiError {
    fn into_response(self) -> Response {
        match self {
            Self::Invalid | Self::Domain(ModernAnalyticsError::Invalid) => {
                StatusCode::UNPROCESSABLE_ENTITY
            }
            Self::Forbidden | Self::Domain(ModernAnalyticsError::Forbidden) => {
                StatusCode::FORBIDDEN
            }
            Self::Domain(ModernAnalyticsError::NotFound) => StatusCode::NOT_FOUND,
            Self::Domain(ModernAnalyticsError::RequiresAsync) => StatusCode::PAYLOAD_TOO_LARGE,
            Self::Domain(ModernAnalyticsError::Unavailable) => StatusCode::SERVICE_UNAVAILABLE,
        }
        .into_response()
    }
}
