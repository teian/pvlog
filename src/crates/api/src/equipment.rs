//! First-class meter, battery and sensor equipment of a system.

use std::sync::Arc;

use async_trait::async_trait;
use axum::{
    Extension, Json, Router,
    extract::{Path, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use pvlog_application::PortError;
use pvlog_domain::{AccountId, ApiScope, EquipmentId, MeterRole, Permission, SystemId, UserId};
use serde::{Deserialize, Serialize};

use crate::{
    AuthorizedRequest, ModernRequestAuthorizer, Problem, RequestAuthorizationError,
    RequestPrincipal, principal_identity,
};

/// Input to create or replace a meter, battery or sensor record.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentInput {
    pub kind: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub meter_role: Option<MeterRole>,
    pub capacity_wh: Option<i64>,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipmentResponse {
    pub id: EquipmentId,
    pub system_id: SystemId,
    pub kind: String,
    pub name: String,
    pub manufacturer: Option<String>,
    pub model: Option<String>,
    pub serial_reference: Option<String>,
    pub meter_role: Option<MeterRole>,
    pub capacity_wh: Option<i64>,
    pub effective_from: i64,
    pub effective_to: Option<i64>,
    pub version: u64,
}

#[async_trait]
pub trait EquipmentApiUseCases: Send + Sync {
    /// Checks an input before it reaches the storage service.
    ///
    /// # Errors
    ///
    /// Returns [`EquipmentApiError::InvalidInput`] when a member is not valid.
    fn validate(&self, input: &EquipmentInput) -> Result<(), EquipmentApiError> {
        let _ = input;
        Ok(())
    }
    async fn list(
        &self,
        account_id: AccountId,
        system_id: SystemId,
        at: i64,
    ) -> Result<Vec<EquipmentResponse>, EquipmentApiError>;
    async fn create(
        &self,
        actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError>;
    async fn update(
        &self,
        actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        equipment_id: EquipmentId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError>;
    async fn delete(
        &self,
        actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        equipment_id: EquipmentId,
    ) -> Result<(), EquipmentApiError>;
}

#[derive(Clone)]
struct EquipmentState {
    service: Arc<dyn EquipmentApiUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
}

pub fn equipment_router(
    service: Arc<dyn EquipmentApiUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
) -> Router {
    Router::new()
        .route(
            "/api/v1/systems/{system_id}/equipment",
            get(list).post(create),
        )
        .route(
            "/api/v1/systems/{system_id}/equipment/{equipment_id}",
            axum::routing::put(update).delete(remove),
        )
        .with_state(EquipmentState {
            service,
            authorizer,
        })
}

async fn list(
    State(state): State<EquipmentState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
) -> Result<Json<Vec<EquipmentResponse>>, EquipmentApiError> {
    let authorized =
        authorize(&state, principal, system_id, false, "system.equipment.list").await?;
    Ok(Json(
        state
            .service
            .list(authorized.account_id, system_id, now())
            .await?,
    ))
}

async fn create(
    State(state): State<EquipmentState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Json(input): Json<EquipmentInput>,
) -> Result<Response, EquipmentApiError> {
    let authorized = authorize(
        &state,
        principal,
        system_id,
        true,
        "system.equipment.create",
    )
    .await?;
    let record = state
        .service
        .create(
            authorized.actor_user_id,
            authorized.account_id,
            system_id,
            input,
        )
        .await?;
    Ok(versioned_response(StatusCode::CREATED, record))
}

async fn update(
    State(state): State<EquipmentState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path((system_id, equipment_id)): Path<(SystemId, EquipmentId)>,
    Json(input): Json<EquipmentInput>,
) -> Result<Response, EquipmentApiError> {
    let authorized = authorize(
        &state,
        principal,
        system_id,
        true,
        "system.equipment.update",
    )
    .await?;
    let record = state
        .service
        .update(
            authorized.actor_user_id,
            authorized.account_id,
            system_id,
            equipment_id,
            input,
        )
        .await?;
    Ok(versioned_response(StatusCode::OK, record))
}

async fn remove(
    State(state): State<EquipmentState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path((system_id, equipment_id)): Path<(SystemId, EquipmentId)>,
) -> Result<StatusCode, EquipmentApiError> {
    let authorized = authorize(
        &state,
        principal,
        system_id,
        true,
        "system.equipment.delete",
    )
    .await?;
    state
        .service
        .delete(
            authorized.actor_user_id,
            authorized.account_id,
            system_id,
            equipment_id,
        )
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

fn versioned_response(status: StatusCode, record: EquipmentResponse) -> Response {
    let version = record.version;
    let mut response = (status, Json(record)).into_response();
    response.headers_mut().insert(
        header::ETAG,
        HeaderValue::from_str(&format!("\"{version}\""))
            .unwrap_or_else(|_| HeaderValue::from_static("\"1\"")),
    );
    response
}

async fn authorize(
    state: &EquipmentState,
    principal: Option<Extension<RequestPrincipal>>,
    system_id: SystemId,
    write: bool,
    action: &'static str,
) -> Result<AuthorizedRequest, EquipmentApiError> {
    let Extension(principal) = principal.ok_or(EquipmentApiError::Forbidden)?;
    if let RequestPrincipal::ApiCredential { scopes, .. } = &principal {
        let scope = if write {
            ApiScope::SystemsWrite
        } else {
            ApiScope::SystemsRead
        };
        if !scopes.contains(&scope) {
            return Err(EquipmentApiError::Forbidden);
        }
    }
    let authorized = state
        .authorizer
        .authorize_system(
            principal_identity(&principal)?,
            system_id,
            if write {
                Permission::SystemManage
            } else {
                Permission::SystemRead
            },
            action,
        )
        .await?;
    Ok(authorized)
}

fn now() -> i64 {
    let value = time::OffsetDateTime::now_utc();
    value.unix_timestamp() * 1_000 + i64::from(value.nanosecond() / 1_000_000)
}

#[derive(Debug)]
pub enum EquipmentApiError {
    Forbidden,
    NotFound,
    InvalidInput(&'static str),
    Unavailable,
}

impl From<RequestAuthorizationError> for EquipmentApiError {
    fn from(value: RequestAuthorizationError) -> Self {
        match value {
            RequestAuthorizationError::Forbidden | RequestAuthorizationError::NotFound => {
                Self::Forbidden
            }
            RequestAuthorizationError::Unavailable => Self::Unavailable,
        }
    }
}

impl From<PortError> for EquipmentApiError {
    fn from(_: PortError) -> Self {
        Self::Unavailable
    }
}

impl IntoResponse for EquipmentApiError {
    fn into_response(self) -> Response {
        if let Self::InvalidInput(field) = self {
            let mut response = (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(Problem {
                    problem_type: "https://pvlog.example/problems/equipment-validation",
                    title: "invalid_equipment_value",
                    status: StatusCode::UNPROCESSABLE_ENTITY.as_u16(),
                    detail: field,
                    request_id: None,
                }),
            )
                .into_response();
            response.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/problem+json"),
            );
            return response;
        }
        let (status, title, detail) = match self {
            Self::Forbidden => (StatusCode::FORBIDDEN, "forbidden", "system_access_denied"),
            Self::NotFound => (StatusCode::NOT_FOUND, "not_found", "equipment_not_found"),
            Self::Unavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "service_unavailable",
                "equipment_service_unavailable",
            ),
            Self::InvalidInput(_) => unreachable!(),
        };
        let mut response = (
            status,
            Json(Problem {
                problem_type: "https://pvlog.example/problems/equipment",
                title,
                status: status.as_u16(),
                detail,
                request_id: None,
            }),
        )
            .into_response();
        response.headers_mut().insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/problem+json"),
        );
        response
    }
}
