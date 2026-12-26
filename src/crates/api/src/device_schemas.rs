//! Device-schema endpoints: bundled and user-defined model schemas with their
//! channel mappings and technical attributes.

use std::sync::Arc;

use async_trait::async_trait;
use axum::{
    Extension, Json, Router,
    extract::{Path, Query, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use pvlog_application::DeviceSchemaQuery;
use pvlog_domain::{
    ApiScope, CatalogRevision, DeviceSchema, DeviceSchemaAttributes, DeviceSchemaId,
    DeviceSchemaKind, DeviceSchemaMapping, DeviceSchemaSource, Permission, SystemId, UserId,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::{
    ModernRequestAuthorizer, Problem, RequestAuthorizationError, RequestPrincipal,
    authorization::principal_identity,
};

const DEFAULT_LIMIT: usize = 25;

/// Search, filter and pagination parameters of the schema list.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaListQuery {
    /// `inverter`, `meter`, `battery`, `sensor` or `solar_module`.
    pub kind: Option<String>,
    /// `system` or `user`.
    pub source: Option<String>,
    pub search: Option<String>,
    pub manufacturer: Option<String>,
    #[serde(default)]
    pub offset: usize,
    #[serde(default = "default_limit")]
    pub limit: usize,
}

const fn default_limit() -> usize {
    DEFAULT_LIMIT
}

/// Definition of a user schema to store.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaInput {
    pub kind: DeviceSchemaKind,
    pub manufacturer: String,
    pub model: String,
    #[serde(default)]
    pub model_aliases: Vec<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub catalog_entry_id: Option<String>,
    #[serde(default)]
    pub attributes: DeviceSchemaAttributes,
    #[serde(default)]
    pub mappings: Vec<DeviceSchemaMapping>,
}

/// One bounded page of device schemas.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSchemaListResponse {
    /// Revision of the bundled schema document.
    pub revision: CatalogRevision,
    pub total: usize,
    pub offset: usize,
    pub limit: usize,
    pub items: Vec<DeviceSchema>,
}

#[async_trait]
pub trait DeviceSchemaApiUseCases: Send + Sync {
    /// Lists bundled and user schemas of a system, filtered and paginated.
    async fn list(
        &self,
        system_id: SystemId,
        query: DeviceSchemaQuery,
    ) -> Result<DeviceSchemaListResponse, DeviceSchemaApiError>;
    /// Reads one schema by identifier.
    async fn read(
        &self,
        system_id: SystemId,
        schema_id: &str,
    ) -> Result<DeviceSchema, DeviceSchemaApiError>;
    /// Creates or replaces a user schema.
    async fn save(
        &self,
        actor: UserId,
        system_id: SystemId,
        schema_id: &str,
        input: DeviceSchemaInput,
    ) -> Result<DeviceSchema, DeviceSchemaApiError>;
    /// Deletes a user schema; unknown ones yield `NotFound`.
    async fn delete(
        &self,
        system_id: SystemId,
        schema_id: &str,
    ) -> Result<(), DeviceSchemaApiError>;
}

#[derive(Clone)]
struct DeviceSchemaState {
    service: Arc<dyn DeviceSchemaApiUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
}

/// Creates the device-schema routes of one system.
pub fn device_schemas_router(
    service: Arc<dyn DeviceSchemaApiUseCases>,
    authorizer: Arc<dyn ModernRequestAuthorizer>,
) -> Router {
    Router::new()
        .route("/api/v1/systems/{system_id}/device-schemas", get(list))
        .route(
            "/api/v1/systems/{system_id}/device-schemas/{schema_id}",
            get(read).put(save).delete(delete),
        )
        .with_state(DeviceSchemaState {
            service,
            authorizer,
        })
}

async fn list(
    State(state): State<DeviceSchemaState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path(system_id): Path<SystemId>,
    Query(query): Query<DeviceSchemaListQuery>,
) -> Result<Json<DeviceSchemaListResponse>, DeviceSchemaApiError> {
    authorize(
        &state,
        principal,
        system_id,
        false,
        "system.device_schema.list",
    )
    .await?;
    let kind = query
        .kind
        .as_deref()
        .map(|value| {
            DeviceSchemaKind::parse(value).ok_or(DeviceSchemaApiError::InvalidInput("unknown_kind"))
        })
        .transpose()?;
    let source = query
        .source
        .as_deref()
        .map(|value| match value {
            "system" => Ok(DeviceSchemaSource::System),
            "user" => Ok(DeviceSchemaSource::User),
            _ => Err(DeviceSchemaApiError::InvalidInput("unknown_source")),
        })
        .transpose()?;
    Ok(Json(
        state
            .service
            .list(
                system_id,
                DeviceSchemaQuery {
                    kind,
                    source,
                    search: query.search,
                    manufacturer: query.manufacturer,
                    offset: query.offset,
                    limit: query.limit,
                },
            )
            .await?,
    ))
}

async fn read(
    State(state): State<DeviceSchemaState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path((system_id, schema_id)): Path<(SystemId, String)>,
) -> Result<Json<DeviceSchema>, DeviceSchemaApiError> {
    authorize(
        &state,
        principal,
        system_id,
        false,
        "system.device_schema.read",
    )
    .await?;
    Ok(Json(state.service.read(system_id, &schema_id).await?))
}

async fn save(
    State(state): State<DeviceSchemaState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path((system_id, schema_id)): Path<(SystemId, String)>,
    Json(input): Json<DeviceSchemaInput>,
) -> Result<Json<DeviceSchema>, DeviceSchemaApiError> {
    let actor = authorize(
        &state,
        principal,
        system_id,
        true,
        "system.device_schema.save",
    )
    .await?;
    Ok(Json(
        state
            .service
            .save(actor, system_id, &schema_id, input)
            .await?,
    ))
}

async fn delete(
    State(state): State<DeviceSchemaState>,
    principal: Option<Extension<RequestPrincipal>>,
    Path((system_id, schema_id)): Path<(SystemId, String)>,
) -> Result<StatusCode, DeviceSchemaApiError> {
    authorize(
        &state,
        principal,
        system_id,
        true,
        "system.device_schema.delete",
    )
    .await?;
    state.service.delete(system_id, &schema_id).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn authorize(
    state: &DeviceSchemaState,
    principal: Option<Extension<RequestPrincipal>>,
    system_id: SystemId,
    write: bool,
    action: &'static str,
) -> Result<UserId, DeviceSchemaApiError> {
    let Extension(principal) = principal.ok_or(DeviceSchemaApiError::Forbidden)?;
    if let RequestPrincipal::ApiCredential { scopes, .. } = &principal {
        let scope = if write {
            ApiScope::SystemsWrite
        } else {
            ApiScope::SystemsRead
        };
        if !scopes.contains(&scope) {
            return Err(DeviceSchemaApiError::Forbidden);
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
    Ok(authorized.actor_user_id)
}

#[derive(Clone, Copy, Debug, Eq, Error, PartialEq)]
pub enum DeviceSchemaApiError {
    #[error("device schema access is forbidden")]
    Forbidden,
    #[error("device schema was not found")]
    NotFound,
    #[error("device schema input is invalid")]
    InvalidInput(&'static str),
    #[error("device schema service is unavailable")]
    Unavailable,
}

impl From<RequestAuthorizationError> for DeviceSchemaApiError {
    fn from(value: RequestAuthorizationError) -> Self {
        match value {
            RequestAuthorizationError::Forbidden | RequestAuthorizationError::NotFound => {
                Self::Forbidden
            }
            RequestAuthorizationError::Unavailable => Self::Unavailable,
        }
    }
}

impl IntoResponse for DeviceSchemaApiError {
    fn into_response(self) -> Response {
        if let Self::InvalidInput(code) = self {
            let mut response = (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(Problem {
                    problem_type: "https://pvlog.example/problems/device-schema-validation",
                    title: "invalid_device_schema",
                    status: StatusCode::UNPROCESSABLE_ENTITY.as_u16(),
                    detail: code,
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
            Self::NotFound => (
                StatusCode::NOT_FOUND,
                "not_found",
                "device_schema_not_found",
            ),
            Self::Unavailable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "service_unavailable",
                "device_schema_service_unavailable",
            ),
            Self::InvalidInput(_) => unreachable!(),
        };
        let mut response = (
            status,
            Json(Problem {
                problem_type: "https://pvlog.example/problems/device-schemas",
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

impl From<DeviceSchemaInput> for DeviceSchema {
    fn from(input: DeviceSchemaInput) -> Self {
        Self {
            id: DeviceSchemaId(String::new()),
            kind: input.kind,
            manufacturer: input.manufacturer,
            model: input.model,
            model_aliases: input.model_aliases,
            revision: "1".to_owned(),
            source: DeviceSchemaSource::User,
            description: input.description,
            catalog_entry_id: input.catalog_entry_id,
            attributes: input.attributes,
            mappings: input.mappings,
            created_at_epoch_millis: None,
            updated_at_epoch_millis: None,
            version: 1,
        }
    }
}
