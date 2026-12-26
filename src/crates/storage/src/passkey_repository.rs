//! Passkey credential, challenge, and authentication-preference persistence.

use async_trait::async_trait;
use pvlog_application::{AuthPreference, PasskeyRecord, PasskeyRepository, PortError};
use pvlog_domain::UserId;
use sqlx::Row as _;
use uuid::Uuid;

fn blob(id: Uuid) -> Vec<u8> {
    id.as_bytes().to_vec()
}

fn parse_uuid(bytes: &[u8]) -> Result<Uuid, PortError> {
    <[u8; 16]>::try_from(bytes)
        .map(Uuid::from_bytes)
        .map_err(|_| PortError::Unavailable)
}

fn parse_user_id(bytes: &[u8]) -> Result<UserId, PortError> {
    UserId::from_uuid(parse_uuid(bytes)?).map_err(|_| PortError::Unavailable)
}

fn parse_preference(value: &str) -> Result<AuthPreference, PortError> {
    AuthPreference::parse(value).map_err(|_| PortError::Unavailable)
}

/// Passkey repository backed by the SQLite management database.
#[cfg(feature = "sqlite")]
#[derive(Clone, Debug)]
pub struct SqlitePasskeyRepository {
    path: std::path::PathBuf,
}

#[cfg(feature = "sqlite")]
impl SqlitePasskeyRepository {
    /// Creates a SQLite passkey repository.
    #[must_use]
    pub fn new(path: std::path::PathBuf) -> Self {
        Self { path }
    }

    async fn connection(
        &self,
    ) -> Result<crate::management_pool::ManagementConnection, sqlx::Error> {
        crate::management_pool::management_connection(&self.path).await
    }
}

/// Passkey repository backed by the PostgreSQL management schema.
#[cfg(feature = "postgres")]
#[derive(Clone)]
pub struct PostgresPasskeyRepository {
    url: String,
}

#[cfg(feature = "postgres")]
impl std::fmt::Debug for PostgresPasskeyRepository {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("PostgresPasskeyRepository")
            .finish_non_exhaustive()
    }
}

#[cfg(feature = "postgres")]
impl PostgresPasskeyRepository {
    /// Creates a PostgreSQL passkey repository.
    #[must_use]
    pub fn new(url: String) -> Self {
        Self { url }
    }

    async fn connection(&self) -> Result<crate::PostgresConnection, sqlx::Error> {
        crate::postgres_connection(&self.url).await
    }
}

#[cfg(feature = "sqlite")]
#[async_trait]
impl PasskeyRepository for SqlitePasskeyRepository {
    async fn save(&self, record: &PasskeyRecord) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO passkey_credentials \
             (id,user_id,name,credential_id,public_key_cose,sign_count,transports_json,created_at,last_used_at) \
             VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET \
             name=excluded.name, public_key_cose=excluded.public_key_cose, \
             sign_count=excluded.sign_count, transports_json=excluded.transports_json, \
             last_used_at=excluded.last_used_at",
        )
        .bind(blob(record.id))
        .bind(blob(record.user_id.as_uuid()))
        .bind(&record.name)
        .bind(&record.credential_id)
        .bind(&record.public_key_cose)
        .bind(record.sign_count)
        .bind(serde_json::to_string(&record.transports).map_err(|_| PortError::Unavailable)?)
        .bind(record.created_at)
        .bind(record.last_used_at)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }

    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let rows = sqlx::query(
            "SELECT id,user_id,name,credential_id,public_key_cose,sign_count,transports_json,created_at,last_used_at \
             FROM passkey_credentials WHERE user_id=? ORDER BY created_at,id",
        )
        .bind(blob(user_id.as_uuid()))
        .fetch_all(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        rows.iter().map(sqlite_record).collect()
    }

    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<bool, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let result = sqlx::query("DELETE FROM passkey_credentials WHERE id=? AND user_id=?")
            .bind(blob(id))
            .bind(blob(user_id.as_uuid()))
            .execute(&mut *connection)
            .await
            .map_err(|_| PortError::Unavailable)?;
        Ok(result.rows_affected() == 1)
    }

    async fn credential_by_credential_id(
        &self,
        credential_id: &[u8],
    ) -> Result<Option<PasskeyRecord>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query(
            "SELECT p.id,p.user_id,p.name,p.credential_id,p.public_key_cose,p.sign_count,p.transports_json,p.created_at,p.last_used_at \
             FROM passkey_credentials p JOIN users u ON u.id=p.user_id AND u.status='active' \
             WHERE p.credential_id=?",
        )
        .bind(credential_id)
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        row.map(|row| sqlite_record(&row)).transpose()
    }

    async fn save_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8; 32],
        expires_at: i64,
    ) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let now = i64::try_from(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| PortError::Unavailable)?
                .as_millis(),
        )
        .unwrap_or(i64::MAX);
        sqlx::query("DELETE FROM passkey_challenges WHERE expires_at<=?")
            .bind(now)
            .execute(&mut *connection)
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO passkey_challenges (id,user_id,purpose,challenge_digest,expires_at,created_at) \
             VALUES (?,?,?,?,?,?)",
        )
        .bind(blob(Uuid::new_v4()))
        .bind(blob(user_id.as_uuid()))
        .bind(purpose)
        .bind(challenge.as_slice())
        .bind(expires_at)
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }

    async fn take_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8],
        now: i64,
    ) -> Result<bool, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let result = sqlx::query(
            "DELETE FROM passkey_challenges WHERE user_id=? AND purpose=? AND challenge_digest=? \
             AND expires_at>?",
        )
        .bind(blob(user_id.as_uuid()))
        .bind(purpose)
        .bind(challenge)
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(result.rows_affected() == 1)
    }

    async fn count_for_user(&self, user_id: UserId) -> Result<u32, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM passkey_credentials WHERE user_id=?")
                .bind(blob(user_id.as_uuid()))
                .fetch_one(&mut *connection)
                .await
                .map_err(|_| PortError::Unavailable)?;
        u32::try_from(count).map_err(|_| PortError::Unavailable)
    }

    async fn find_user_by_email(
        &self,
        normalized_email: &str,
    ) -> Result<Option<(UserId, String, String)>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query(
            "SELECT id,display_name,email FROM users WHERE lower(email)=lower(?) AND status='active'",
        )
        .bind(normalized_email)
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        row.map(|row| {
            Ok((
                parse_user_id(&row.get::<Vec<u8>, _>("id"))?,
                row.get("display_name"),
                row.get("email"),
            ))
        })
        .transpose()
    }

    async fn user_profile(&self, user_id: UserId) -> Result<Option<(String, String)>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row =
            sqlx::query("SELECT display_name,email FROM users WHERE id=? AND status='active'")
                .bind(blob(user_id.as_uuid()))
                .fetch_optional(&mut *connection)
                .await
                .map_err(|_| PortError::Unavailable)?;
        Ok(row.map(|row| (row.get("display_name"), row.get("email"))))
    }

    async fn auth_preference(&self, user_id: UserId) -> Result<Option<AuthPreference>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query("SELECT preference FROM user_auth_preferences WHERE user_id=?")
            .bind(blob(user_id.as_uuid()))
            .fetch_optional(&mut *connection)
            .await
            .map_err(|_| PortError::Unavailable)?;
        row.map(|row| parse_preference(&row.get::<String, _>("preference")))
            .transpose()
    }

    async fn save_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
        now: i64,
    ) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO user_auth_preferences (user_id,preference,updated_at) VALUES (?,?,?) \
             ON CONFLICT(user_id) DO UPDATE SET preference=excluded.preference, updated_at=excluded.updated_at",
        )
        .bind(blob(user_id.as_uuid()))
        .bind(preference.as_str())
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }
}

#[cfg(feature = "postgres")]
#[async_trait]
impl PasskeyRepository for PostgresPasskeyRepository {
    async fn save(&self, record: &PasskeyRecord) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO management.passkey_credentials \
             (id,user_id,name,credential_id,public_key_cose,sign_count,transports,created_at,last_used_at) \
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET \
             name=excluded.name, public_key_cose=excluded.public_key_cose, \
             sign_count=excluded.sign_count, transports=excluded.transports, \
             last_used_at=excluded.last_used_at",
        )
        .bind(record.id)
        .bind(record.user_id.as_uuid())
        .bind(&record.name)
        .bind(&record.credential_id)
        .bind(&record.public_key_cose)
        .bind(i64::from(record.sign_count))
        .bind(serde_json::to_value(&record.transports).map_err(|_| PortError::Unavailable)?)
        .bind(record.created_at)
        .bind(record.last_used_at)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }

    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let rows = sqlx::query(
            "SELECT id,user_id,name,credential_id,public_key_cose,sign_count,transports,created_at,last_used_at \
             FROM management.passkey_credentials WHERE user_id=$1 ORDER BY created_at,id",
        )
        .bind(user_id.as_uuid())
        .fetch_all(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        rows.iter().map(postgres_record).collect()
    }

    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<bool, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let result =
            sqlx::query("DELETE FROM management.passkey_credentials WHERE id=$1 AND user_id=$2")
                .bind(id)
                .bind(user_id.as_uuid())
                .execute(&mut *connection)
                .await
                .map_err(|_| PortError::Unavailable)?;
        Ok(result.rows_affected() == 1)
    }

    async fn credential_by_credential_id(
        &self,
        credential_id: &[u8],
    ) -> Result<Option<PasskeyRecord>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query(
            "SELECT p.id,p.user_id,p.name,p.credential_id,p.public_key_cose,p.sign_count,p.transports,p.created_at,p.last_used_at \
             FROM management.passkey_credentials p JOIN management.users u ON u.id=p.user_id AND u.status='active' \
             WHERE p.credential_id=$1",
        )
        .bind(credential_id)
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        row.map(|row| postgres_record(&row)).transpose()
    }

    async fn save_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8; 32],
        expires_at: i64,
    ) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let now = i64::try_from(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| PortError::Unavailable)?
                .as_millis(),
        )
        .unwrap_or(i64::MAX);
        sqlx::query("DELETE FROM management.passkey_challenges WHERE expires_at<=$1")
            .bind(now)
            .execute(&mut *connection)
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO management.passkey_challenges \
             (id,user_id,purpose,challenge_digest,expires_at,created_at) VALUES ($1,$2,$3,$4,$5,$6)",
        )
        .bind(Uuid::new_v4())
        .bind(user_id.as_uuid())
        .bind(purpose)
        .bind(challenge.as_slice())
        .bind(expires_at)
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }

    async fn take_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8],
        now: i64,
    ) -> Result<bool, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let result = sqlx::query(
            "DELETE FROM management.passkey_challenges WHERE user_id=$1 AND purpose=$2 \
             AND challenge_digest=$3 AND expires_at>$4",
        )
        .bind(user_id.as_uuid())
        .bind(purpose)
        .bind(challenge)
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(result.rows_affected() == 1)
    }

    async fn count_for_user(&self, user_id: UserId) -> Result<u32, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM management.passkey_credentials WHERE user_id=$1",
        )
        .bind(user_id.as_uuid())
        .fetch_one(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        u32::try_from(count).map_err(|_| PortError::Unavailable)
    }

    async fn find_user_by_email(
        &self,
        normalized_email: &str,
    ) -> Result<Option<(UserId, String, String)>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query(
            "SELECT id,display_name,email FROM management.users \
             WHERE lower(email)=lower($1) AND status='active'",
        )
        .bind(normalized_email)
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        row.map(|row| {
            let id: Uuid = row.get("id");
            Ok((
                UserId::from_uuid(id).map_err(|_| PortError::Unavailable)?,
                row.get("display_name"),
                row.get("email"),
            ))
        })
        .transpose()
    }

    async fn user_profile(&self, user_id: UserId) -> Result<Option<(String, String)>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row = sqlx::query(
            "SELECT display_name,email FROM management.users WHERE id=$1 AND status='active'",
        )
        .bind(user_id.as_uuid())
        .fetch_optional(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(row.map(|row| (row.get("display_name"), row.get("email"))))
    }

    async fn auth_preference(&self, user_id: UserId) -> Result<Option<AuthPreference>, PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        let row =
            sqlx::query("SELECT preference FROM management.user_auth_preferences WHERE user_id=$1")
                .bind(user_id.as_uuid())
                .fetch_optional(&mut *connection)
                .await
                .map_err(|_| PortError::Unavailable)?;
        row.map(|row| parse_preference(&row.get::<String, _>("preference")))
            .transpose()
    }

    async fn save_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
        now: i64,
    ) -> Result<(), PortError> {
        let mut connection = self
            .connection()
            .await
            .map_err(|_| PortError::Unavailable)?;
        sqlx::query(
            "INSERT INTO management.user_auth_preferences (user_id,preference,updated_at) VALUES ($1,$2,$3) \
             ON CONFLICT(user_id) DO UPDATE SET preference=excluded.preference, updated_at=excluded.updated_at",
        )
        .bind(user_id.as_uuid())
        .bind(preference.as_str())
        .bind(now)
        .execute(&mut *connection)
        .await
        .map_err(|_| PortError::Unavailable)?;
        Ok(())
    }
}

#[cfg(feature = "sqlite")]
fn sqlite_record(row: &sqlx::sqlite::SqliteRow) -> Result<PasskeyRecord, PortError> {
    Ok(PasskeyRecord {
        id: parse_uuid(&row.get::<Vec<u8>, _>("id"))?,
        user_id: parse_user_id(&row.get::<Vec<u8>, _>("user_id"))?,
        name: row.get("name"),
        credential_id: row.get("credential_id"),
        public_key_cose: row.get("public_key_cose"),
        sign_count: u32::try_from(row.get::<i64, _>("sign_count"))
            .map_err(|_| PortError::Unavailable)?,
        transports: serde_json::from_str(&row.get::<String, _>("transports_json"))
            .map_err(|_| PortError::Unavailable)?,
        created_at: row.get("created_at"),
        last_used_at: row.get("last_used_at"),
    })
}

#[cfg(feature = "postgres")]
fn postgres_record(row: &sqlx::postgres::PgRow) -> Result<PasskeyRecord, PortError> {
    let id: Uuid = row.get("id");
    let user_id: Uuid = row.get("user_id");
    Ok(PasskeyRecord {
        id,
        user_id: UserId::from_uuid(user_id).map_err(|_| PortError::Unavailable)?,
        name: row.get("name"),
        credential_id: row.get("credential_id"),
        public_key_cose: row.get("public_key_cose"),
        sign_count: u32::try_from(row.get::<i64, _>("sign_count"))
            .map_err(|_| PortError::Unavailable)?,
        transports: serde_json::from_value(row.get("transports"))
            .map_err(|_| PortError::Unavailable)?,
        created_at: row.get("created_at"),
        last_used_at: row.get("last_used_at"),
    })
}
