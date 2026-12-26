//! Production passkey API adapter backed by management persistence.

use std::sync::Arc;

use crate::SystemClock;
use async_trait::async_trait;
use pvlog_api::{PasskeyApiError, PasskeyApiUseCases};
use pvlog_application::{
    AuthPreference, AuthenticatePasskeyInput, PasskeyError, PasskeyRepository, PasskeyService,
    PasskeyUseCases, RegisterPasskeyInput,
};
use pvlog_domain::UserId;
use pvlog_storage::DatabaseTarget;
use uuid::Uuid;

/// Runtime passkey API service.
pub struct ManagementPasskeyApi {
    service: PasskeyService,
}

impl ManagementPasskeyApi {
    /// Builds the passkey service from the database target and public site URL.
    ///
    /// # Errors
    ///
    /// Returns an error when the relying-party identifier or origin is missing, or
    /// when the configured database backend is not compiled in.
    pub fn new(target: &DatabaseTarget, public_base_url: &url::Url) -> Result<Self, PasskeyError> {
        let repository: Arc<dyn PasskeyRepository> = match target {
            DatabaseTarget::Sqlite {
                management_path, ..
            } => {
                #[cfg(feature = "sqlite")]
                {
                    Arc::new(pvlog_storage::SqlitePasskeyRepository::new(
                        management_path.clone(),
                    ))
                }
                #[cfg(not(feature = "sqlite"))]
                {
                    let _ = management_path;
                    return Err(PasskeyError::Unavailable);
                }
            }
            DatabaseTarget::Postgres { url } => {
                #[cfg(feature = "postgres")]
                {
                    Arc::new(pvlog_storage::PostgresPasskeyRepository::new(url.clone()))
                }
                #[cfg(not(feature = "postgres"))]
                {
                    let _ = url;
                    return Err(PasskeyError::Unavailable);
                }
            }
        };
        let rp_id = public_base_url.host_str().unwrap_or_default().to_owned();
        let origin = public_base_url.origin().ascii_serialization();
        Ok(Self {
            service: PasskeyService::new(repository, Arc::new(SystemClock), rp_id, origin)?,
        })
    }
}

#[async_trait]
impl PasskeyApiUseCases for ManagementPasskeyApi {
    async fn list(
        &self,
        user_id: UserId,
    ) -> Result<Vec<pvlog_application::PasskeyRecord>, PasskeyApiError> {
        self.service
            .list(user_id)
            .await
            .map_err(|_| PasskeyApiError::Unavailable)
    }

    async fn begin_registration(
        &self,
        user_id: UserId,
    ) -> Result<serde_json::Value, PasskeyApiError> {
        self.service
            .begin_registration(user_id)
            .await
            .map_err(map_error)
    }

    async fn finish_registration(
        &self,
        user_id: UserId,
        input: RegisterPasskeyInput,
    ) -> Result<pvlog_application::PasskeyRecord, PasskeyApiError> {
        self.service
            .finish_registration(user_id, input)
            .await
            .map_err(map_error)
    }

    async fn begin_login(&self, email: &str) -> Result<serde_json::Value, PasskeyApiError> {
        self.service
            .begin_login(email)
            .await
            .map(|options| options.options)
            .map_err(map_error)
    }

    async fn finish_login(
        &self,
        input: AuthenticatePasskeyInput,
    ) -> Result<UserId, PasskeyApiError> {
        self.service.finish_login(input).await.map_err(map_error)
    }

    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<(), PasskeyApiError> {
        self.service.delete(user_id, id).await.map_err(map_error)
    }

    async fn auth_preference(&self, user_id: UserId) -> Result<AuthPreference, PasskeyApiError> {
        self.service
            .auth_preference(user_id)
            .await
            .map_err(map_error)
    }

    async fn set_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
    ) -> Result<AuthPreference, PasskeyApiError> {
        self.service
            .set_auth_preference(user_id, preference)
            .await
            .map_err(map_error)
    }
}

fn map_error(error: pvlog_application::PasskeyError) -> PasskeyApiError {
    match error {
        pvlog_application::PasskeyError::InvalidInput => PasskeyApiError::Invalid,
        pvlog_application::PasskeyError::Rejected => PasskeyApiError::Rejected,
        pvlog_application::PasskeyError::Conflict => PasskeyApiError::Conflict,
        pvlog_application::PasskeyError::LimitReached => PasskeyApiError::LimitReached,
        pvlog_application::PasskeyError::NotFound => PasskeyApiError::NotFound,
        pvlog_application::PasskeyError::InvalidConfiguration
        | pvlog_application::PasskeyError::Unavailable => PasskeyApiError::Unavailable,
    }
}
