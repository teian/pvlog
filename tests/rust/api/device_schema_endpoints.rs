use async_trait::async_trait;
use axum::{
    Extension,
    body::Body,
    http::{Method, Request, StatusCode},
};
use pvlog_api::{
    AuthorizedRequest, DeviceSchemaApiError, DeviceSchemaApiUseCases, DeviceSchemaInput,
    DeviceSchemaListResponse, ModernRequestAuthorizer, RequestAuthorizationError, RequestPrincipal,
    device_schemas_router,
};
use pvlog_application::DeviceSchemaQuery;
use pvlog_domain::{
    AccountId, ApiScope, CatalogRevision, DeviceSchema, DeviceSchemaAttributes, DeviceSchemaId,
    DeviceSchemaKind, DeviceSchemaSource, Permission, PrincipalId, SystemId, UserId,
};
use std::{collections::BTreeSet, error::Error, sync::Arc};
use tower::ServiceExt as _;

#[tokio::test]
async fn device_schema_routes_authorize_and_validate_queries() -> Result<(), Box<dyn Error>> {
    let account = AccountId::new();
    let system = SystemId::new();
    let user = UserId::new();
    let service = Arc::new(Stub);
    let authorizer = Arc::new(Authorizer { account, user });

    let anonymous = device_schemas_router(service.clone(), authorizer.clone())
        .oneshot(
            Request::builder()
                .uri(format!("/api/v1/systems/{system}/device-schemas"))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(anonymous.status(), StatusCode::FORBIDDEN);

    let read_only = RequestPrincipal::ApiCredential {
        id: pvlog_domain::ApiCredentialId::new(),
        owner_user_id: user,
        account_id: account,
        system_id: Some(system),
        scopes: BTreeSet::from([ApiScope::SystemsRead]),
    };
    let app = device_schemas_router(service.clone(), authorizer.clone())
        .layer(Extension(read_only.clone()));
    let listed = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/systems/{system}/device-schemas?kind=inverter&source=system"
                ))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(listed.status(), StatusCode::OK);

    let bad_kind = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(format!(
                    "/api/v1/systems/{system}/device-schemas?kind=toaster"
                ))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(bad_kind.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let problem: serde_json::Value =
        serde_json::from_slice(&axum::body::to_bytes(bad_kind.into_body(), 1024).await?)?;
    assert_eq!(problem["detail"], "unknown_kind");

    let write_body = r#"{"kind":"inverter","manufacturer":"Test","model":"Model","mappings":[]}"#;
    let read_scope_write = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri(format!(
                    "/api/v1/systems/{system}/device-schemas/custom-model"
                ))
                .header("content-type", "application/json")
                .body(Body::from(write_body))?,
        )
        .await?;
    assert_eq!(read_scope_write.status(), StatusCode::FORBIDDEN);

    let writer = RequestPrincipal::ApiCredential {
        id: pvlog_domain::ApiCredentialId::new(),
        owner_user_id: user,
        account_id: account,
        system_id: Some(system),
        scopes: BTreeSet::from([ApiScope::SystemsRead, ApiScope::SystemsWrite]),
    };
    let app = device_schemas_router(service, authorizer).layer(Extension(writer));
    let saved = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri(format!(
                    "/api/v1/systems/{system}/device-schemas/custom-model"
                ))
                .header("content-type", "application/json")
                .body(Body::from(write_body))?,
        )
        .await?;
    assert_eq!(saved.status(), StatusCode::OK);
    let detail: serde_json::Value =
        serde_json::from_slice(&axum::body::to_bytes(saved.into_body(), 4096).await?)?;
    assert_eq!(detail["source"], "user");

    let deleted = app
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!(
                    "/api/v1/systems/{system}/device-schemas/custom-model"
                ))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(deleted.status(), StatusCode::NO_CONTENT);
    Ok(())
}

struct Stub;

#[async_trait]
impl DeviceSchemaApiUseCases for Stub {
    async fn list(
        &self,
        _system_id: SystemId,
        _query: DeviceSchemaQuery,
    ) -> Result<DeviceSchemaListResponse, DeviceSchemaApiError> {
        Ok(DeviceSchemaListResponse {
            revision: CatalogRevision("test".to_owned()),
            total: 0,
            offset: 0,
            limit: 25,
            items: Vec::new(),
        })
    }

    async fn read(
        &self,
        _system_id: SystemId,
        schema_id: &str,
    ) -> Result<DeviceSchema, DeviceSchemaApiError> {
        Ok(schema(schema_id))
    }

    async fn save(
        &self,
        _actor: UserId,
        _system_id: SystemId,
        schema_id: &str,
        input: DeviceSchemaInput,
    ) -> Result<DeviceSchema, DeviceSchemaApiError> {
        if input.manufacturer.is_empty() {
            return Err(DeviceSchemaApiError::InvalidInput("invalid_identity"));
        }
        let mut schema = schema(schema_id);
        schema.kind = input.kind;
        schema.manufacturer = input.manufacturer;
        schema.model = input.model;
        Ok(schema)
    }

    async fn delete(
        &self,
        _system_id: SystemId,
        _schema_id: &str,
    ) -> Result<(), DeviceSchemaApiError> {
        Ok(())
    }
}

fn schema(id: &str) -> DeviceSchema {
    DeviceSchema {
        id: DeviceSchemaId(id.to_owned()),
        kind: DeviceSchemaKind::Inverter,
        manufacturer: "Test".to_owned(),
        model: "Model".to_owned(),
        model_aliases: Vec::new(),
        revision: "1".to_owned(),
        source: DeviceSchemaSource::User,
        description: None,
        catalog_entry_id: None,
        attributes: DeviceSchemaAttributes::default(),
        mappings: Vec::new(),
        created_at_epoch_millis: None,
        updated_at_epoch_millis: None,
        version: 1,
    }
}

struct Authorizer {
    account: AccountId,
    user: UserId,
}

#[async_trait]
impl ModernRequestAuthorizer for Authorizer {
    async fn authorize_instance(
        &self,
        _principal: PrincipalId,
        _permission: Permission,
        _action: &'static str,
    ) -> Result<UserId, RequestAuthorizationError> {
        Ok(self.user)
    }

    async fn authorize_account(
        &self,
        _principal: PrincipalId,
        _account_id: AccountId,
        _permission: Permission,
        _action: &'static str,
    ) -> Result<AuthorizedRequest, RequestAuthorizationError> {
        Ok(AuthorizedRequest {
            actor_user_id: self.user,
            account_id: self.account,
        })
    }

    async fn authorize_system(
        &self,
        _principal: PrincipalId,
        _system_id: SystemId,
        _permission: Permission,
        _action: &'static str,
    ) -> Result<AuthorizedRequest, RequestAuthorizationError> {
        Ok(AuthorizedRequest {
            actor_user_id: self.user,
            account_id: self.account,
        })
    }
}
