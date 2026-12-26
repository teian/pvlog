use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{patch, post},
};
use pvlog_application::{
    BatchIngestionMode, ChannelReading, CorrectObservation, DecimalValue, EnergyInput,
    ModernTelemetryError, ModernTelemetryUseCases, NormalizeObservation, ObservationSupplements,
    PowerUnit, RejectedChannel, ReportedDevice,
};
use pvlog_domain::{
    ApiCredentialId, ApiScope, BatteryFlowState, CanonicalObservation, MeasurementValues,
    ObservationId, ObservationSource, ObservationSourceKind, Permission, QualityFlags, SystemId,
    UserId, UtcTimestamp, Watts,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::Arc,
};

#[derive(Clone)]
struct TelemetryState {
    service: Arc<dyn ModernTelemetryUseCases>,
    authorizer: Arc<dyn crate::ModernRequestAuthorizer>,
}
pub fn telemetry_router(
    service: Arc<dyn ModernTelemetryUseCases>,
    authorizer: Arc<dyn crate::ModernRequestAuthorizer>,
) -> Router {
    Router::new()
        .route("/api/v1/systems/{system_id}/observations", post(single))
        .route(
            "/api/v1/systems/{system_id}/observations/batch",
            post(batch),
        )
        .route(
            "/api/v1/systems/{system_id}/observations/{observation_id}",
            patch(correct).delete(remove),
        )
        .with_state(TelemetryState {
            service,
            authorizer,
        })
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ObservationBody {
    observed_at_epoch_millis: i64,
    generation_power_watts: Option<i64>,
    generation_energy_wh: Option<i64>,
    consumption_power_watts: Option<i64>,
    consumption_energy_wh: Option<i64>,
    /// Lifetime counters; interval energy is derived from them when it is not supplied.
    generation_lifetime_wh: Option<i64>,
    consumption_lifetime_wh: Option<i64>,
    /// Grid flows, each in its own direction and never negative.
    grid_import_power_watts: Option<i64>,
    grid_export_power_watts: Option<i64>,
    grid_import_energy_wh: Option<i64>,
    grid_export_energy_wh: Option<i64>,
    voltage_millivolts: Option<u32>,
    temperature_millidegrees_celsius: Option<i32>,
    /// Battery of the whole system: state of charge from 0 to 10000, power
    /// that is positive while charging, and the energy currently stored.
    battery_state_of_charge_basis_points: Option<i32>,
    battery_power_watts: Option<i64>,
    battery_energy_wh: Option<i64>,
    /// Identity of the devices the source reads.
    #[serde(default)]
    devices: Vec<ReportedDeviceBody>,
    /// Short text from the source, at most 30 characters.
    message: Option<String>,
    source_reference: Option<String>,
    /// Per-meter readings keyed by the source's own channel names.
    #[serde(default)]
    channels: BTreeMap<String, ChannelReadingBody>,
    /// Marks a reading sent only to prove the connection. It is validated but
    /// stored apart from the system's telemetry.
    #[serde(default)]
    test: bool,
}

/// What a source reports about one of its devices. An absent member leaves
/// what is already known untouched.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportedDeviceBody {
    /// The source's identifier of the device; for an inverter its serial number.
    id: String,
    kind: Option<String>,
    manufacturer: Option<String>,
    family_id: Option<String>,
    configured_name: Option<String>,
    reported_name: Option<String>,
    model: Option<String>,
    firmware: Option<String>,
    transport: Option<String>,
    rating: Option<ReportedDeviceRatingBody>,
    role: Option<String>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportedDeviceRatingBody {
    ac_power_w: Option<i64>,
    capacity_wh: Option<i64>,
    mppt_count: Option<i64>,
}

impl From<ReportedDeviceBody> for ReportedDevice {
    fn from(body: ReportedDeviceBody) -> Self {
        Self {
            id: body.id,
            kind: body.kind,
            manufacturer: body.manufacturer,
            family_id: body.family_id,
            configured_name: body.configured_name,
            reported_name: body.reported_name,
            model: body.model,
            firmware: body.firmware,
            transport: body.transport,
            rated_power_watts: body.rating.as_ref().and_then(|rating| rating.ac_power_w),
            capacity_wh: body.rating.as_ref().and_then(|rating| rating.capacity_wh),
            mppt_count: body.rating.and_then(|rating| rating.mppt_count),
            role: body.role,
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChannelReadingBody {
    power_watts: Option<i64>,
    energy_watt_hours: Option<i64>,
    /// Value in the channel's unit; may have decimal places.
    value: Option<serde_json::Number>,
    /// Unit of `value`. It must match the channel's unit once that is known.
    unit: Option<String>,
    /// Free-form marker; only "estimated" changes how the value is flagged.
    quality: Option<String>,
}
/// Longest unit a channel value may state, counted in characters.
const MAXIMUM_UNIT_CHARACTERS: usize = 16;

impl ChannelReadingBody {
    /// Converts the wire form, refusing a number that is not plain decimal
    /// notation and a unit that is empty, too long or not printable.
    fn reading(self) -> Result<ChannelReading, TelemetryApiError> {
        let invalid = || TelemetryApiError::Domain(ModernTelemetryError::InvalidField("channels"));
        let value = self
            .value
            .map(|number| DecimalValue::parse(&number.to_string()).ok_or_else(invalid))
            .transpose()?;
        if self.unit.as_ref().is_some_and(|unit| {
            unit.is_empty()
                || unit.chars().count() > MAXIMUM_UNIT_CHARACTERS
                || unit.chars().any(char::is_control)
        }) {
            return Err(invalid());
        }
        Ok(ChannelReading {
            power_watts: self.power_watts,
            energy_watt_hours: self.energy_watt_hours,
            value,
            unit: self.unit,
            estimated: self.quality.as_deref() == Some("estimated"),
        })
    }
}

/// A stored reading as it is returned, with the channel values it could not keep.
#[derive(Serialize)]
struct IngestedBody {
    #[serde(flatten)]
    observation: CanonicalObservation,
    #[serde(rename = "rejectedChannels", skip_serializing_if = "Vec::is_empty")]
    rejected_channels: Vec<RejectedChannel>,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum BatchModeBody {
    Atomic,
    Partial,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BatchItemBody {
    idempotency_key: String,
    #[serde(flatten)]
    observation: ObservationBody,
}
#[derive(Deserialize)]
struct BatchBody {
    mode: BatchModeBody,
    items: Vec<BatchItemBody>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorrectionBody {
    expected_version: u64,
    reason: String,
    generation_power_watts: Option<i64>,
    delete: bool,
}

async fn single(
    State(state): State<TelemetryState>,
    principal: Option<Extension<crate::RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    headers: HeaderMap,
    Json(body): Json<ObservationBody>,
) -> Result<Response, TelemetryApiError> {
    let writer =
        authorize_telemetry_write(&state, principal, system_id, "telemetry.ingest").await?;
    let command = command(
        system_id,
        writer.credential_id,
        writer.identity,
        idempotency_key(&headers)?,
        body,
    )?;
    let ingested = state.service.ingest(command).await?;
    Ok((
        StatusCode::CREATED,
        Json(IngestedBody {
            observation: ingested.observation,
            rejected_channels: ingested.rejected_channels,
        }),
    )
        .into_response())
}
async fn batch(
    State(state): State<TelemetryState>,
    principal: Option<Extension<crate::RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Json(body): Json<BatchBody>,
) -> Result<Response, TelemetryApiError> {
    let writer =
        authorize_telemetry_write(&state, principal, system_id, "telemetry.ingest_batch").await?;
    // A test reading proves one connection; it has no place in a batch of data.
    if body.items.iter().any(|item| item.observation.test) {
        return Err(TelemetryApiError::Invalid);
    }
    let commands = body
        .items
        .into_iter()
        .map(|item| {
            command(
                system_id,
                writer.credential_id,
                writer.identity.clone(),
                item.idempotency_key,
                item.observation,
            )
        })
        .collect::<Result<Vec<_>, _>>()?;
    let mode = match body.mode {
        BatchModeBody::Atomic => BatchIngestionMode::Atomic,
        BatchModeBody::Partial => BatchIngestionMode::Partial,
    };
    Ok((
        StatusCode::OK,
        Json(state.service.ingest_batch(commands, mode).await?),
    )
        .into_response())
}
async fn correct(
    State(state): State<TelemetryState>,
    principal: Option<Extension<crate::RequestPrincipal>>,
    Path((system_id, observation_id)): Path<(SystemId, ObservationId)>,
    Json(body): Json<CorrectionBody>,
) -> Result<Response, TelemetryApiError> {
    let replacement = (!body.delete).then(|| MeasurementValues {
        generation_power: body.generation_power_watts.map(Watts::new),
        ..MeasurementValues::default()
    });
    let actor = authorize_telemetry_write(&state, principal, system_id, "telemetry.correct")
        .await?
        .actor;
    let visible = state
        .service
        .correct(CorrectObservation {
            observation_id,
            system_id,
            actor,
            expected_version: body.expected_version,
            replacement,
            reason: body.reason,
        })
        .await?;
    Ok((StatusCode::OK, Json(visible)).into_response())
}
async fn remove(
    State(state): State<TelemetryState>,
    principal: Option<Extension<crate::RequestPrincipal>>,
    Path((system_id, observation_id)): Path<(SystemId, ObservationId)>,
    headers: HeaderMap,
) -> Result<StatusCode, TelemetryApiError> {
    let version = headers
        .get(header::IF_MATCH)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.trim_matches('"').parse().ok())
        .ok_or(TelemetryApiError::Invalid)?;
    let reason = headers
        .get("x-correction-reason")
        .and_then(|value| value.to_str().ok())
        .map(ToOwned::to_owned)
        .ok_or(TelemetryApiError::Invalid)?;
    let actor = authorize_telemetry_write(&state, principal, system_id, "telemetry.delete")
        .await?
        .actor;
    state
        .service
        .delete(CorrectObservation {
            observation_id,
            system_id,
            actor,
            expected_version: version,
            replacement: None,
            reason,
        })
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn authorize_telemetry_write(
    state: &TelemetryState,
    principal: Option<Extension<crate::RequestPrincipal>>,
    system_id: SystemId,
    action: &'static str,
) -> Result<TelemetryWriter, TelemetryApiError> {
    let Extension(principal) = principal.ok_or(TelemetryApiError::Forbidden)?;
    if let crate::RequestPrincipal::ApiCredential {
        system_id: allowed_system,
        scopes,
        ..
    } = &principal
        && (!scopes.contains(&ApiScope::TelemetryWrite)
            || allowed_system.is_some_and(|allowed| allowed != system_id))
    {
        return Err(TelemetryApiError::Forbidden);
    }
    let identity = principal.safe_ingestion_identity();
    let credential_id = match &principal {
        crate::RequestPrincipal::ApiCredential { id, .. } => Some(*id),
        crate::RequestPrincipal::User(_) => None,
    };
    let authorized = state
        .authorizer
        .authorize_system(
            crate::principal_identity(&principal)?,
            system_id,
            Permission::TelemetryWrite,
            action,
        )
        .await?;
    Ok(TelemetryWriter {
        actor: authorized.actor_user_id,
        identity,
        credential_id,
    })
}

/// Who may write telemetry for this request, and under which identity.
struct TelemetryWriter {
    actor: UserId,
    /// Non-secret namespace for idempotency keys.
    identity: String,
    /// API credential used, when the request was not made by a signed-in user.
    credential_id: Option<ApiCredentialId>,
}
fn idempotency_key(headers: &HeaderMap) -> Result<String, TelemetryApiError> {
    headers
        .get("idempotency-key")
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or(TelemetryApiError::Invalid)
}
fn command(
    system_id: SystemId,
    credential_id: Option<ApiCredentialId>,
    idempotency_namespace: String,
    idempotency_key: String,
    body: ObservationBody,
) -> Result<NormalizeObservation, TelemetryApiError> {
    let observed_at = UtcTimestamp::from_epoch_millis(body.observed_at_epoch_millis)
        .map_err(|_| TelemetryApiError::Invalid)?;
    let channel_readings = body
        .channels
        .into_iter()
        .map(|(key, reading)| Ok((key, reading.reading()?)))
        .collect::<Result<BTreeMap<_, _>, TelemetryApiError>>()?;
    Ok(NormalizeObservation {
        system_id,
        credential_id,
        test: body.test,
        observed_at,
        received_at: observed_at,
        generation_power: body
            .generation_power_watts
            .map(|value| (value, PowerUnit::Watts)),
        generation_energy: body.generation_energy_wh.map(|value| EnergyInput {
            value,
            unit: pvlog_application::EnergyUnit::WattHours,
            cumulative: false,
            reset_sequence: 0,
        }),
        consumption_power: body
            .consumption_power_watts
            .map(|value| (value, PowerUnit::Watts)),
        consumption_energy: body.consumption_energy_wh.map(|value| EnergyInput {
            value,
            unit: pvlog_application::EnergyUnit::WattHours,
            cumulative: false,
            reset_sequence: 0,
        }),
        voltage_millivolts: body.voltage_millivolts,
        temperature_millidegrees_celsius: body.temperature_millidegrees_celsius,
        battery_energy: body.battery_energy_wh.map(|value| EnergyInput {
            value,
            unit: pvlog_application::EnergyUnit::WattHours,
            cumulative: false,
            reset_sequence: 0,
        }),
        battery_power: body
            .battery_power_watts
            .map(|value| (value, PowerUnit::Watts)),
        battery_state_of_charge_basis_points: body.battery_state_of_charge_basis_points,
        battery_flow_state: BatteryFlowState::Unknown,
        extended: BTreeMap::new(),
        registered_channels: BTreeSet::new(),
        channel_readings,
        supplements: ObservationSupplements {
            generation_lifetime_wh: body.generation_lifetime_wh,
            consumption_lifetime_wh: body.consumption_lifetime_wh,
            grid_import_power_watts: body.grid_import_power_watts,
            grid_export_power_watts: body.grid_export_power_watts,
            grid_import_energy_wh: body.grid_import_energy_wh,
            grid_export_energy_wh: body.grid_export_energy_wh,
            message: body.message,
            devices: body.devices.into_iter().map(Into::into).collect(),
        },
        source: ObservationSource {
            kind: ObservationSourceKind::ModernApi,
            source_reference: body.source_reference,
        },
        idempotency_namespace,
        idempotency_key,
        quality: QualityFlags::NONE,
    })
}

enum TelemetryApiError {
    Forbidden,
    NotFound,
    Unavailable,
    Invalid,
    Domain(ModernTelemetryError),
}
impl From<ModernTelemetryError> for TelemetryApiError {
    fn from(value: ModernTelemetryError) -> Self {
        Self::Domain(value)
    }
}
impl From<crate::RequestAuthorizationError> for TelemetryApiError {
    fn from(value: crate::RequestAuthorizationError) -> Self {
        match value {
            crate::RequestAuthorizationError::Forbidden => Self::Forbidden,
            crate::RequestAuthorizationError::NotFound => Self::NotFound,
            crate::RequestAuthorizationError::Unavailable => Self::Unavailable,
        }
    }
}
impl IntoResponse for TelemetryApiError {
    /// Renders the error as an RFC 9457 `application/problem+json` response.
    /// A rejected member is named in `detail` by its wire name.
    fn into_response(self) -> Response {
        let (status, title, detail, retry) = match self {
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden", "forbidden", None),
            Self::NotFound | Self::Domain(ModernTelemetryError::NotFound) => {
                (StatusCode::NOT_FOUND, "not_found", "not_found", None)
            }
            Self::Invalid | Self::Domain(ModernTelemetryError::Invalid) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_observation",
                "observation_is_invalid",
                None,
            ),
            Self::Domain(ModernTelemetryError::InvalidField(field)) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "invalid_observation",
                field,
                None,
            ),
            Self::Domain(ModernTelemetryError::Conflict) => (
                StatusCode::CONFLICT,
                "conflict",
                "observation_conflict",
                None,
            ),
            Self::Domain(ModernTelemetryError::Overloaded {
                retry_after_seconds,
            }) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "overloaded",
                "ingestion_is_overloaded",
                Some(retry_after_seconds),
            ),
            Self::Unavailable | Self::Domain(ModernTelemetryError::Repository(_)) => (
                StatusCode::SERVICE_UNAVAILABLE,
                "service_unavailable",
                "telemetry_service_unavailable",
                None,
            ),
        };
        let mut response = (
            status,
            Json(serde_json::json!({
                "type": "https://pvlog.example/problems/telemetry",
                "title": title,
                "status": status.as_u16(),
                "detail": detail,
            })),
        )
            .into_response();
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/problem+json"),
        );
        if let Some(retry) = retry
            && let Ok(value) = HeaderValue::from_str(&retry.to_string())
        {
            response.headers_mut().insert(header::RETRY_AFTER, value);
        }
        response
    }
}
