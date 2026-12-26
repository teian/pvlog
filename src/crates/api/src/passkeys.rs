//! Passkey registration, sign-in, and preference endpoints.

use std::sync::Arc;

use async_trait::async_trait;
use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use pvlog_application::{
    AuthPreference, AuthenticatePasskeyInput, BrowserSessionUseCases, PasskeyError, PasskeyRecord,
    PortError, RegisterPasskeyInput,
};
use pvlog_domain::UserId;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::{RequestPrincipal, SessionBootstrapUseCases, sessions::login_response};

/// Passkey metadata returned to the signed-in user.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasskeyResponse {
    pub id: Uuid,
    pub name: String,
    pub credential_id: String,
    pub transports: Vec<String>,
    pub created_at_epoch_millis: i64,
    pub last_used_at_epoch_millis: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthPreferenceResponse {
    pub preference: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinishRegistrationBody {
    name: String,
    client_data_json: String,
    attestation_object: String,
    #[serde(default)]
    transports: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FinishLoginBody {
    credential_id: String,
    client_data_json: String,
    authenticator_data: String,
    signature: String,
}

#[derive(Deserialize)]
struct LoginOptionsBody {
    email: String,
}

#[derive(Deserialize)]
struct PreferenceBody {
    preference: String,
}

/// Passkey operations exposed by the HTTP adapter.
#[async_trait]
pub trait PasskeyApiUseCases: Send + Sync {
    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PasskeyApiError>;
    async fn begin_registration(
        &self,
        user_id: UserId,
    ) -> Result<serde_json::Value, PasskeyApiError>;
    async fn finish_registration(
        &self,
        user_id: UserId,
        input: RegisterPasskeyInput,
    ) -> Result<PasskeyRecord, PasskeyApiError>;
    async fn begin_login(&self, email: &str) -> Result<serde_json::Value, PasskeyApiError>;
    async fn finish_login(
        &self,
        input: AuthenticatePasskeyInput,
    ) -> Result<UserId, PasskeyApiError>;
    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<(), PasskeyApiError>;
    async fn auth_preference(&self, user_id: UserId) -> Result<AuthPreference, PasskeyApiError>;
    async fn set_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
    ) -> Result<AuthPreference, PasskeyApiError>;
}

#[derive(Clone)]
struct PasskeyState {
    service: Arc<dyn PasskeyApiUseCases>,
    sessions: Arc<dyn BrowserSessionUseCases>,
    bootstrap: Arc<dyn SessionBootstrapUseCases>,
}

/// Builds the passkey registration, login, and preference router.
pub fn passkeys_router(
    service: Arc<dyn PasskeyApiUseCases>,
    sessions: Arc<dyn BrowserSessionUseCases>,
    bootstrap: Arc<dyn SessionBootstrapUseCases>,
) -> Router {
    Router::new()
        .route("/api/v1/auth/passkeys/login/options", post(login_options))
        .route("/api/v1/auth/passkeys/login", post(login))
        .route(
            "/api/v1/account/passkeys",
            get(list).post(finish_registration),
        )
        .route(
            "/api/v1/account/passkeys/options",
            post(registration_options),
        )
        .route(
            "/api/v1/account/passkeys/{passkey_id}",
            axum::routing::delete(delete),
        )
        .route(
            "/api/v1/account/auth-preference",
            get(auth_preference).put(set_auth_preference),
        )
        .with_state(PasskeyState {
            service,
            sessions,
            bootstrap,
        })
}

fn user_id(principal: Option<&Extension<RequestPrincipal>>) -> Result<UserId, PasskeyApiError> {
    match principal {
        Some(Extension(RequestPrincipal::User(user_id))) => Ok(*user_id),
        _ => Err(PasskeyApiError::Forbidden),
    }
}

async fn login_options(
    State(state): State<PasskeyState>,
    Json(body): Json<LoginOptionsBody>,
) -> Result<Json<serde_json::Value>, PasskeyApiError> {
    Ok(Json(state.service.begin_login(&body.email).await?))
}

async fn login(
    State(state): State<PasskeyState>,
    Json(body): Json<FinishLoginBody>,
) -> Result<Response, PasskeyApiError> {
    let input = AuthenticatePasskeyInput {
        credential_id: decode(&body.credential_id)?,
        client_data_json: decode(&body.client_data_json)?,
        authenticator_data: decode(&body.authenticator_data)?,
        signature: decode(&body.signature)?,
    };
    let user_id = state.service.finish_login(input).await?;
    let browser_session = state
        .sessions
        .issue(user_id)
        .await
        .map_err(|_| PasskeyApiError::Unavailable)?;
    let bootstrap = state
        .bootstrap
        .bootstrap(user_id)
        .await
        .map_err(|_| PasskeyApiError::Unavailable)?;
    Ok(login_response(&browser_session, bootstrap))
}

async fn list(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
) -> Result<Json<Vec<PasskeyResponse>>, PasskeyApiError> {
    let records = state.service.list(user_id(principal.as_ref())?).await?;
    Ok(Json(records.iter().map(passkey_response).collect()))
}

async fn registration_options(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
) -> Result<Json<serde_json::Value>, PasskeyApiError> {
    Ok(Json(
        state
            .service
            .begin_registration(user_id(principal.as_ref())?)
            .await?,
    ))
}

async fn finish_registration(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
    Json(body): Json<FinishRegistrationBody>,
) -> Result<Response, PasskeyApiError> {
    let input = RegisterPasskeyInput {
        name: body.name,
        client_data_json: decode(&body.client_data_json)?,
        attestation_object: decode(&body.attestation_object)?,
        transports: body.transports,
    };
    let record = state
        .service
        .finish_registration(user_id(principal.as_ref())?, input)
        .await?;
    Ok((StatusCode::CREATED, Json(passkey_response(&record))).into_response())
}

async fn delete(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(passkey_id): Path<Uuid>,
) -> Result<StatusCode, PasskeyApiError> {
    state
        .service
        .delete(user_id(principal.as_ref())?, passkey_id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn auth_preference(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
) -> Result<Json<AuthPreferenceResponse>, PasskeyApiError> {
    let preference = state
        .service
        .auth_preference(user_id(principal.as_ref())?)
        .await?;
    Ok(Json(AuthPreferenceResponse {
        preference: preference.as_str().to_owned(),
    }))
}

async fn set_auth_preference(
    State(state): State<PasskeyState>,
    principal: Option<Extension<RequestPrincipal>>,
    Json(body): Json<PreferenceBody>,
) -> Result<Json<AuthPreferenceResponse>, PasskeyApiError> {
    let preference =
        AuthPreference::parse(&body.preference).map_err(|_| PasskeyApiError::Invalid)?;
    let preference = state
        .service
        .set_auth_preference(user_id(principal.as_ref())?, preference)
        .await?;
    Ok(Json(AuthPreferenceResponse {
        preference: preference.as_str().to_owned(),
    }))
}

fn decode(value: &str) -> Result<Vec<u8>, PasskeyApiError> {
    URL_SAFE_NO_PAD
        .decode(value)
        .or_else(|_| base64::engine::general_purpose::STANDARD.decode(value))
        .map_err(|_| PasskeyApiError::Invalid)
}

impl From<PasskeyError> for PasskeyApiError {
    fn from(value: PasskeyError) -> Self {
        match value {
            PasskeyError::InvalidInput => Self::Invalid,
            PasskeyError::Rejected => Self::Rejected,
            PasskeyError::Conflict => Self::Conflict,
            PasskeyError::LimitReached => Self::LimitReached,
            PasskeyError::NotFound => Self::NotFound,
            PasskeyError::InvalidConfiguration | PasskeyError::Unavailable => Self::Unavailable,
        }
    }
}

/// Passkey API failure with safe HTTP mapping.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PasskeyApiError {
    Forbidden,
    Invalid,
    Rejected,
    Conflict,
    LimitReached,
    NotFound,
    Unavailable,
}

impl IntoResponse for PasskeyApiError {
    fn into_response(self) -> Response {
        let status = match self {
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::Invalid | Self::LimitReached => StatusCode::UNPROCESSABLE_ENTITY,
            Self::Rejected => StatusCode::UNAUTHORIZED,
            Self::Conflict => StatusCode::CONFLICT,
            Self::NotFound => StatusCode::NOT_FOUND,
            Self::Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        };
        status.into_response()
    }
}

impl From<PortError> for PasskeyApiError {
    fn from(_: PortError) -> Self {
        Self::Unavailable
    }
}

/// Converts persisted passkey records to public metadata.
#[must_use]
pub fn passkey_response(record: &PasskeyRecord) -> PasskeyResponse {
    PasskeyResponse {
        id: record.id,
        name: record.name.clone(),
        credential_id: URL_SAFE_NO_PAD.encode(&record.credential_id),
        transports: record.transports.clone(),
        created_at_epoch_millis: record.created_at,
        last_used_at_epoch_millis: record.last_used_at,
    }
}
