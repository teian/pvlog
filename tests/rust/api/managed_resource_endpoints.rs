use async_trait::async_trait;
use axum::{
    Extension,
    body::Body,
    http::{Method, Request, StatusCode},
};
use pvlog_api::{
    AuthorizedRequest, EquipmentApiError, EquipmentApiUseCases, EquipmentInput, EquipmentResponse,
    InverterApiError, InverterApiUseCases, InverterInput, InverterResponse,
    ModernRequestAuthorizer, PvStringResponse, RequestAuthorizationError, RequestPrincipal,
    equipment_router, inverters_router, managed_resources_router,
};
use pvlog_application::{
    CreateManagedResource, ManagedResource, ManagedResourceError, ManagedResourceKind,
    ManagedResourceService, ModernApiActor,
};
use pvlog_domain::{
    AccountId, ApiScope, EquipmentId, InverterId, Permission, PrincipalId, StringId, SystemId,
    UserId,
};
use std::{collections::BTreeSet, error::Error, sync::Arc};
use tower::ServiceExt as _;

#[tokio::test]
async fn all_managed_resource_routes_require_scopes_and_emit_etags() -> Result<(), Box<dyn Error>> {
    let account = AccountId::new();
    let system = SystemId::new();
    let actor = ModernApiActor {
        user_id: UserId::new(),
        scopes: BTreeSet::from([ApiScope::SystemsRead, ApiScope::SystemsWrite]),
    };
    let app = managed_resources_router(Arc::new(Stub)).layer(Extension(actor));
    for path in [
        format!("/api/v1/accounts/{account}/systems/{system}/equipment"),
        format!("/api/v1/accounts/{account}/systems/{system}/tariffs"),
        format!("/api/v1/accounts/{account}/systems/{system}/channels"),
        format!("/api/v1/accounts/{account}/memberships"),
        format!("/api/v1/accounts/{account}/credentials"),
    ] {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri(path)
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"name":"example"}"#))?,
            )
            .await?;
        assert_eq!(response.status(), StatusCode::CREATED);
        assert_eq!(
            response
                .headers()
                .get("etag")
                .and_then(|value| value.to_str().ok()),
            Some("\"1\"")
        );
    }
    let forbidden = managed_resources_router(Arc::new(Stub))
        .oneshot(
            Request::builder()
                .uri(format!("/api/v1/accounts/{account}/memberships"))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);
    Ok(())
}

#[tokio::test]
async fn inverter_routes_authorize_system_and_emit_nested_aggregate() -> Result<(), Box<dyn Error>>
{
    let account = AccountId::new();
    let system = SystemId::new();
    let user = UserId::new();
    let app = inverters_router(
        Arc::new(InverterStub { system }),
        Arc::new(Authorizer { account, user }),
    )
    .layer(Extension(RequestPrincipal::User(user)));
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/systems/{system}/inverters"))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"name":"Roof inverter","ratedPowerWatts":8000,"effectiveFrom":1,"strings":[{"name":"South roof","panelCount":20,"modulePeakPowerWatts":400,"orientationDegrees":180,"tiltDegrees":35,"effectiveFrom":1}]}"#,
                ))?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::CREATED);
    assert_eq!(
        response
            .headers()
            .get("etag")
            .and_then(|value| value.to_str().ok()),
        Some("\"1\"")
    );
    let inverter_id = InverterId::new();
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri(format!(
                    "/api/v1/systems/{system}/inverters/{inverter_id}"
                ))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"name":"Updated inverter","ratedPowerWatts":9000,"effectiveFrom":1,"strings":[{"name":"West roof","panelCount":20,"modulePeakPowerWatts":450,"orientationDegrees":270,"tiltDegrees":30,"effectiveFrom":1}]}"#,
                ))?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::OK);
    let response = app
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/v1/systems/{system}/inverters/{inverter_id}"))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    Ok(())
}

#[tokio::test]
async fn equipment_routes_create_meter_and_battery_without_inverters() -> Result<(), Box<dyn Error>>
{
    let account = AccountId::new();
    let system = SystemId::new();
    let user = UserId::new();
    let app = equipment_router(
        Arc::new(EquipmentStub {
            system,
            equipment: std::sync::Mutex::new(Vec::new()),
        }),
        Arc::new(Authorizer { account, user }),
    )
    .layer(Extension(RequestPrincipal::User(user)));
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/systems/{system}/equipment"))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"kind":"meter","name":"Grid meter","manufacturer":"Eastron","serialReference":"M1","meterRole":"grid","effectiveFrom":1}"#,
                ))?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::CREATED);
    assert_eq!(
        response
            .headers()
            .get("etag")
            .and_then(|value| value.to_str().ok()),
        Some("\"1\"")
    );
    let battery = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri(format!("/api/v1/systems/{system}/equipment"))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"kind":"battery","name":"House battery","capacityWh":10240,"effectiveFrom":1}"#,
                ))?,
        )
        .await?;
    assert_eq!(battery.status(), StatusCode::CREATED);
    let list = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/api/v1/systems/{system}/equipment"))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(list.status(), StatusCode::OK);
    let equipment_id = EquipmentId::new();
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::PUT)
                .uri(format!(
                    "/api/v1/systems/{system}/equipment/{equipment_id}"
                ))
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"kind":"meter","name":"Grid meter 2","meterRole":"consumption","effectiveFrom":1}"#,
                ))?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::OK);
    let response = app
        .oneshot(
            Request::builder()
                .method(Method::DELETE)
                .uri(format!("/api/v1/systems/{system}/equipment/{equipment_id}"))
                .body(Body::empty())?,
        )
        .await?;
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    Ok(())
}

struct EquipmentStub {
    system: SystemId,
    equipment: std::sync::Mutex<Vec<EquipmentResponse>>,
}
#[async_trait]
impl EquipmentApiUseCases for EquipmentStub {
    async fn list(
        &self,
        _account_id: AccountId,
        system_id: SystemId,
        _at: i64,
    ) -> Result<Vec<EquipmentResponse>, EquipmentApiError> {
        assert_eq!(system_id, self.system);
        Ok(self
            .equipment
            .lock()
            .map_err(|_| EquipmentApiError::Unavailable)?
            .clone())
    }
    async fn create(
        &self,
        _actor: UserId,
        _account_id: AccountId,
        system_id: SystemId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError> {
        assert_eq!(system_id, self.system);
        let record = equipment_response(EquipmentId::new(), system_id, input);
        self.equipment
            .lock()
            .map_err(|_| EquipmentApiError::Unavailable)?
            .push(record.clone());
        Ok(record)
    }
    async fn update(
        &self,
        _actor: UserId,
        _account_id: AccountId,
        system_id: SystemId,
        equipment_id: EquipmentId,
        input: EquipmentInput,
    ) -> Result<EquipmentResponse, EquipmentApiError> {
        assert_eq!(system_id, self.system);
        Ok(equipment_response(equipment_id, system_id, input))
    }
    async fn delete(
        &self,
        _actor: UserId,
        _account_id: AccountId,
        system_id: SystemId,
        _equipment_id: EquipmentId,
    ) -> Result<(), EquipmentApiError> {
        assert_eq!(system_id, self.system);
        Ok(())
    }
}

fn equipment_response(
    id: EquipmentId,
    system_id: SystemId,
    input: EquipmentInput,
) -> EquipmentResponse {
    EquipmentResponse {
        id,
        system_id,
        kind: input.kind,
        name: input.name,
        manufacturer: input.manufacturer,
        model: input.model,
        serial_reference: input.serial_reference,
        meter_role: input.meter_role,
        capacity_wh: input.capacity_wh,
        effective_from: input.effective_from,
        effective_to: input.effective_to,
        version: 1,
    }
}

struct Stub;
#[async_trait]
impl ManagedResourceService for Stub {
    async fn list(
        &self,
        _actor: &ModernApiActor,
        _account: AccountId,
        _system: Option<SystemId>,
        _kind: ManagedResourceKind,
    ) -> Result<Vec<ManagedResource>, ManagedResourceError> {
        Ok(Vec::new())
    }
    async fn create(
        &self,
        _actor: &ModernApiActor,
        command: CreateManagedResource,
    ) -> Result<ManagedResource, ManagedResourceError> {
        Ok(ManagedResource {
            id: uuid::Uuid::now_v7(),
            account_id: command.account_id,
            system_id: command.system_id,
            kind: command.kind,
            version: 1,
            attributes: command.attributes,
        })
    }
}

struct InverterStub {
    system: SystemId,
}
#[async_trait]
impl InverterApiUseCases for InverterStub {
    async fn list(
        &self,
        _account_id: AccountId,
        _system_id: SystemId,
        _at: i64,
    ) -> Result<Vec<InverterResponse>, InverterApiError> {
        Ok(Vec::new())
    }

    async fn create(
        &self,
        _actor: UserId,
        _account_id: AccountId,
        system_id: SystemId,
        input: InverterInput,
    ) -> Result<InverterResponse, InverterApiError> {
        assert_eq!(system_id, self.system);
        let inverter_id = InverterId::new();
        Ok(InverterResponse {
            id: inverter_id,
            system_id,
            name: input.name,
            manufacturer: input.manufacturer,
            model: input.model,
            serial_reference: input.serial_reference,
            rated_power_watts: input.rated_power_watts,
            catalog_entry_id: None,
            catalog_revision: None,
            value_provenance: pvlog_domain::EquipmentValueProvenance::Manual,
            specification_snapshot: input.specification_snapshot,
            effective_from: input.effective_from,
            effective_to: input.effective_to,
            version: 1,
            firmware_version: None,
            firmware_changed_at: None,
            trackers: Vec::new(),
            strings: input
                .strings
                .into_iter()
                .map(|string| PvStringResponse {
                    id: StringId::new(),
                    inverter_id,
                    name: string.name,
                    tracker: string.tracker,
                    panel_count: string.panel_count,
                    panel_manufacturer: string.panel_manufacturer,
                    panel_model: string.panel_model,
                    rated_power_watts: string
                        .panel_count
                        .zip(string.module_peak_power_watts)
                        .map(|(count, peak)| i64::from(count) * peak),
                    module_catalog_entry_id: None,
                    module_catalog_revision: None,
                    value_provenance: pvlog_domain::EquipmentValueProvenance::Manual,
                    module_specification_snapshot: string.module_specification_snapshot,
                    module_peak_power_watts: string.module_peak_power_watts,
                    total_peak_power_watts: string
                        .panel_count
                        .zip(string.module_peak_power_watts)
                        .map(|(count, peak)| i64::from(count) * peak),
                    orientation_degrees: string.orientation_degrees,
                    tilt_degrees: string.tilt_degrees,
                    temperature_coefficient_ppm_per_celsius: string
                        .temperature_coefficient_ppm_per_celsius,
                    shading: string.shading,
                    effective_from: string.effective_from,
                    effective_to: string.effective_to,
                })
                .collect(),
        })
    }

    async fn update(
        &self,
        actor: UserId,
        account_id: AccountId,
        system_id: SystemId,
        _inverter_id: pvlog_domain::InverterId,
        input: InverterInput,
    ) -> Result<InverterResponse, InverterApiError> {
        self.create(actor, account_id, system_id, input).await
    }

    async fn delete(
        &self,
        _actor: UserId,
        _account_id: AccountId,
        system_id: SystemId,
        _inverter_id: InverterId,
    ) -> Result<(), InverterApiError> {
        assert_eq!(system_id, self.system);
        Ok(())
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
