//! Passkey (WebAuthn/FIDO2) registration, login, and credential lifecycle.

use std::sync::Arc;

use async_trait::async_trait;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use pvlog_domain::UserId;
use ring::{
    digest,
    signature::{ECDSA_P256_SHA256_ASN1, UnparsedPublicKey},
};
use thiserror::Error;
use uuid::Uuid;

use crate::{Clock, PortError};

const MAX_PASSKEYS_PER_USER: u32 = 20;
const CHALLENGE_LIFETIME_MILLIS: i64 = 5 * 60 * 1_000;
const FLAG_USER_PRESENT: u8 = 0x01;
const FLAG_ATTESTED_CREDENTIAL_DATA: u8 = 0x40;
const COSE_ALG_ES256: i64 = -7;
const COSE_KTY_EC2: i64 = 2;
const COSE_CRV_P256: i64 = 1;

/// User preference for how sign-in should be offered.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum AuthPreference {
    /// Only passkeys (password remains a recovery fallback).
    Passkey,
    /// Passkey and password.
    Both,
    /// Only password.
    Password,
}

impl AuthPreference {
    /// Returns the stable API identifier.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Passkey => "passkey",
            Self::Both => "both",
            Self::Password => "password",
        }
    }

    /// Parses a stable API identifier.
    ///
    /// # Errors
    ///
    /// Returns an error for unknown identifiers.
    pub fn parse(value: &str) -> Result<Self, PasskeyError> {
        match value {
            "passkey" => Ok(Self::Passkey),
            "both" => Ok(Self::Both),
            "password" => Ok(Self::Password),
            _ => Err(PasskeyError::InvalidInput),
        }
    }
}

/// Registered passkey metadata with the public key needed for verification.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeyRecord {
    pub id: Uuid,
    pub user_id: UserId,
    pub name: String,
    pub credential_id: Vec<u8>,
    pub public_key_cose: Vec<u8>,
    pub sign_count: u32,
    pub transports: Vec<String>,
    pub created_at: i64,
    pub last_used_at: Option<i64>,
}

/// Start result for passkey sign-in: challenge plus stored user binding.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PasskeyLoginOptions {
    /// `PublicKeyCredentialRequestOptions` JSON.
    pub options: serde_json::Value,
    /// User the challenge is bound to, or `None` for unknown emails.
    pub user_id: Option<UserId>,
}

/// Persistence boundary for passkeys, challenges, and preferences.
#[async_trait]
pub trait PasskeyRepository: Send + Sync {
    async fn save(&self, record: &PasskeyRecord) -> Result<(), PortError>;
    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PortError>;
    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<bool, PortError>;
    async fn credential_by_credential_id(
        &self,
        credential_id: &[u8],
    ) -> Result<Option<PasskeyRecord>, PortError>;
    async fn save_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8; 32],
        expires_at: i64,
    ) -> Result<(), PortError>;
    async fn take_challenge(
        &self,
        user_id: UserId,
        purpose: &str,
        challenge: &[u8],
        now: i64,
    ) -> Result<bool, PortError>;
    async fn count_for_user(&self, user_id: UserId) -> Result<u32, PortError>;
    async fn find_user_by_email(
        &self,
        normalized_email: &str,
    ) -> Result<Option<(UserId, String, String)>, PortError>;
    async fn user_profile(&self, user_id: UserId) -> Result<Option<(String, String)>, PortError>;
    async fn auth_preference(&self, user_id: UserId) -> Result<Option<AuthPreference>, PortError>;
    async fn save_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
        now: i64,
    ) -> Result<(), PortError>;
}

/// Registration input decoded by the API adapter.
#[derive(Clone, Debug)]
pub struct RegisterPasskeyInput {
    /// User-defined device label shown in the passkey list.
    pub name: String,
    /// WebAuthn clientDataJSON bytes.
    pub client_data_json: Vec<u8>,
    /// WebAuthn attestationObject bytes.
    pub attestation_object: Vec<u8>,
    /// Requested transports (e.g. `internal`, `usb`).
    pub transports: Vec<String>,
}

/// Authentication assertion decoded by the API adapter.
#[derive(Clone, Debug)]
pub struct AuthenticatePasskeyInput {
    /// WebAuthn credential ID bytes.
    pub credential_id: Vec<u8>,
    /// WebAuthn clientDataJSON bytes.
    pub client_data_json: Vec<u8>,
    /// WebAuthn authenticatorData bytes.
    pub authenticator_data: Vec<u8>,
    /// WebAuthn DER-encoded ECDSA signature.
    pub signature: Vec<u8>,
}

/// Passkey use cases exposed to browser and login endpoints.
#[async_trait]
pub trait PasskeyUseCases: Send + Sync {
    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PortError>;
    async fn begin_registration(&self, user_id: UserId) -> Result<serde_json::Value, PasskeyError>;
    async fn finish_registration(
        &self,
        user_id: UserId,
        input: RegisterPasskeyInput,
    ) -> Result<PasskeyRecord, PasskeyError>;
    async fn begin_login(&self, email: &str) -> Result<PasskeyLoginOptions, PasskeyError>;
    async fn finish_login(&self, input: AuthenticatePasskeyInput) -> Result<UserId, PasskeyError>;
    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<(), PasskeyError>;
    async fn auth_preference(&self, user_id: UserId) -> Result<AuthPreference, PasskeyError>;
    async fn set_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
    ) -> Result<AuthPreference, PasskeyError>;
}

/// Production passkey service with WebAuthn ES256 verification.
pub struct PasskeyService {
    repository: Arc<dyn PasskeyRepository>,
    clock: Arc<dyn Clock>,
    rp_id: String,
    origin: String,
}

impl PasskeyService {
    /// Creates a passkey service bound to one origin and relying-party identifier.
    ///
    /// # Errors
    ///
    /// Returns an error when the relying-party identifier or origin is empty.
    pub fn new(
        repository: Arc<dyn PasskeyRepository>,
        clock: Arc<dyn Clock>,
        rp_id: String,
        origin: String,
    ) -> Result<Self, PasskeyError> {
        if rp_id.trim().is_empty() || origin.trim().is_empty() {
            return Err(PasskeyError::InvalidConfiguration);
        }
        Ok(Self {
            repository,
            clock,
            rp_id,
            origin,
        })
    }

    fn now(&self) -> Result<i64, PasskeyError> {
        i64::try_from(self.clock.now().epoch_millis()).map_err(|_| PasskeyError::Unavailable)
    }

    fn random_challenge() -> [u8; 32] {
        let mut challenge = [0_u8; 32];
        challenge[..16].copy_from_slice(Uuid::new_v4().as_bytes());
        challenge[16..].copy_from_slice(Uuid::new_v4().as_bytes());
        challenge
    }

    fn expected_rp_id_hash(&self) -> [u8; 32] {
        let digest = digest::digest(&digest::SHA256, self.rp_id.as_bytes());
        let mut hash = [0_u8; 32];
        hash.copy_from_slice(digest.as_ref());
        hash
    }

    fn validate_rp_id(&self, authenticator_data: &[u8]) -> Result<(), PasskeyError> {
        if authenticator_data.len() < 32 || authenticator_data[..32] != self.expected_rp_id_hash() {
            return Err(PasskeyError::Rejected);
        }
        Ok(())
    }

    fn validate_origin(
        &self,
        client_data_json: &[u8],
        expected_type: &str,
    ) -> Result<[u8; 32], PasskeyError> {
        let value: serde_json::Value =
            serde_json::from_slice(client_data_json).map_err(|_| PasskeyError::Rejected)?;
        let kind = value
            .get("type")
            .and_then(serde_json::Value::as_str)
            .ok_or(PasskeyError::Rejected)?;
        let challenge = value
            .get("challenge")
            .and_then(serde_json::Value::as_str)
            .ok_or(PasskeyError::Rejected)?;
        let origin = value
            .get("origin")
            .and_then(serde_json::Value::as_str)
            .ok_or(PasskeyError::Rejected)?;
        if kind != expected_type || origin != self.origin {
            return Err(PasskeyError::Rejected);
        }
        let decoded = URL_SAFE_NO_PAD
            .decode(challenge)
            .map_err(|_| PasskeyError::Rejected)?;
        decoded.try_into().map_err(|_| PasskeyError::Rejected)
    }
}

#[async_trait]
impl PasskeyUseCases for PasskeyService {
    async fn list(&self, user_id: UserId) -> Result<Vec<PasskeyRecord>, PortError> {
        self.repository.list(user_id).await
    }

    async fn begin_registration(&self, user_id: UserId) -> Result<serde_json::Value, PasskeyError> {
        let now = self.now()?;
        let (display_name, account_email) = self
            .repository
            .user_profile(user_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            .ok_or(PasskeyError::Rejected)?;
        let challenge = Self::random_challenge();
        let challenge_digest = *blake3::hash(&challenge).as_bytes();
        self.repository
            .save_challenge(
                user_id,
                "registration",
                &challenge_digest,
                now.saturating_add(CHALLENGE_LIFETIME_MILLIS),
            )
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        let existing = self
            .repository
            .list(user_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        let user_handle = URL_SAFE_NO_PAD.encode(user_id.as_uuid().as_bytes());
        let exclude = existing
            .iter()
            .map(|record| {
                serde_json::json!({
                    "type": "public-key",
                    "id": URL_SAFE_NO_PAD.encode(&record.credential_id),
                })
            })
            .collect::<Vec<_>>();
        Ok(serde_json::json!({
            "challenge": URL_SAFE_NO_PAD.encode(challenge),
            "rp": { "name": "PVLog", "id": self.rp_id },
            "user": {
                "id": user_handle,
                "name": account_email,
                "displayName": if display_name.trim().is_empty() { account_email.clone() } else { display_name },
            },
            "pubKeyCredParams": [{ "type": "public-key", "alg": COSE_ALG_ES256 }],
            "timeout": CHALLENGE_LIFETIME_MILLIS,
            "attestation": "none",
            "authenticatorSelection": { "residentKey": "preferred", "userVerification": "preferred" },
            "excludeCredentials": exclude,
        }))
    }

    async fn finish_registration(
        &self,
        user_id: UserId,
        input: RegisterPasskeyInput,
    ) -> Result<PasskeyRecord, PasskeyError> {
        let name = input.name.trim();
        if name.is_empty() || name.chars().count() > 120 {
            return Err(PasskeyError::InvalidInput);
        }
        let now = self.now()?;
        let challenge = self.validate_origin(&input.client_data_json, "webauthn.create")?;
        let digest = *blake3::hash(&challenge).as_bytes();
        if !self
            .repository
            .take_challenge(user_id, "registration", &digest, now)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
        {
            return Err(PasskeyError::Rejected);
        }
        if self
            .repository
            .count_for_user(user_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            >= MAX_PASSKEYS_PER_USER
        {
            return Err(PasskeyError::LimitReached);
        }
        let attestation = parse_cbor(&input.attestation_object)?;
        let Some(Cbor::Bytes(auth_data)) = attestation.map_get("authData") else {
            return Err(PasskeyError::Rejected);
        };
        let auth_data = auth_data.clone();
        self.validate_rp_id(&auth_data)?;
        let parsed = parse_authenticator_data(&auth_data)?;
        if parsed.flags & FLAG_ATTESTED_CREDENTIAL_DATA == 0 {
            return Err(PasskeyError::Rejected);
        }
        let credential_id = parsed.credential_id.ok_or(PasskeyError::Rejected)?;
        let public_key_cose = parsed.public_key_cose.ok_or(PasskeyError::Rejected)?;
        if self
            .repository
            .credential_by_credential_id(&credential_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            .is_some()
        {
            return Err(PasskeyError::Conflict);
        }
        let record = PasskeyRecord {
            id: Uuid::new_v4(),
            user_id,
            name: name.to_owned(),
            credential_id,
            public_key_cose,
            sign_count: parsed.sign_count,
            transports: normalize_transports(input.transports),
            created_at: now,
            last_used_at: None,
        };
        self.repository
            .save(&record)
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        Ok(record)
    }

    async fn begin_login(&self, email: &str) -> Result<PasskeyLoginOptions, PasskeyError> {
        let now = self.now()?;
        let challenge = Self::random_challenge();
        let digest = *blake3::hash(&challenge).as_bytes();
        let normalized = email.trim().to_lowercase();
        let found = self
            .repository
            .find_user_by_email(&normalized)
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        let user_id = found.as_ref().map(|(id, _, _)| *id);
        let allow = if let Some((user_id, _, _)) = found {
            let preference = self
                .repository
                .auth_preference(user_id)
                .await
                .map_err(|_| PasskeyError::Unavailable)?
                .unwrap_or(AuthPreference::Both);
            if preference == AuthPreference::Password {
                Vec::new()
            } else {
                self.repository
                    .save_challenge(
                        user_id,
                        "authentication",
                        &digest,
                        now.saturating_add(CHALLENGE_LIFETIME_MILLIS),
                    )
                    .await
                    .map_err(|_| PasskeyError::Unavailable)?;
                self.repository
                    .list(user_id)
                    .await
                    .map_err(|_| PasskeyError::Unavailable)?
                    .into_iter()
                    .map(|record| {
                        serde_json::json!({
                            "type": "public-key",
                            "id": URL_SAFE_NO_PAD.encode(&record.credential_id),
                        })
                    })
                    .collect::<Vec<_>>()
            }
        } else {
            Vec::new()
        };
        Ok(PasskeyLoginOptions {
            options: serde_json::json!({
                "challenge": URL_SAFE_NO_PAD.encode(challenge),
                "rpId": self.rp_id,
                "timeout": CHALLENGE_LIFETIME_MILLIS,
                "userVerification": "preferred",
                "allowCredentials": allow,
            }),
            user_id,
        })
    }

    async fn finish_login(&self, input: AuthenticatePasskeyInput) -> Result<UserId, PasskeyError> {
        let now = self.now()?;
        let record = self
            .repository
            .credential_by_credential_id(&input.credential_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            .ok_or(PasskeyError::Rejected)?;
        let preference = self
            .repository
            .auth_preference(record.user_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            .unwrap_or(AuthPreference::Both);
        if preference == AuthPreference::Password {
            return Err(PasskeyError::Rejected);
        }
        let challenge = self.validate_origin(&input.client_data_json, "webauthn.get")?;
        let digest = *blake3::hash(&challenge).as_bytes();
        if !self
            .repository
            .take_challenge(record.user_id, "authentication", &digest, now)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
        {
            return Err(PasskeyError::Rejected);
        }
        self.validate_rp_id(&input.authenticator_data)?;
        let parsed = parse_authenticator_data(&input.authenticator_data)?;
        if parsed.flags & FLAG_USER_PRESENT == 0 {
            return Err(PasskeyError::Rejected);
        }
        let client_hash = digest::digest(&digest::SHA256, &input.client_data_json);
        let mut signed = Vec::with_capacity(input.authenticator_data.len() + 32);
        signed.extend_from_slice(&input.authenticator_data);
        signed.extend_from_slice(client_hash.as_ref());
        let public_key = cose_public_key(&record.public_key_cose)?;
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_ASN1, public_key)
            .verify(&signed, &input.signature)
            .map_err(|_| PasskeyError::Rejected)?;
        if parsed.sign_count != 0 && parsed.sign_count <= record.sign_count {
            return Err(PasskeyError::Rejected);
        }
        let mut updated = record;
        updated.sign_count = parsed.sign_count;
        updated.last_used_at = Some(now);
        self.repository
            .save(&updated)
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        Ok(updated.user_id)
    }

    async fn delete(&self, user_id: UserId, id: Uuid) -> Result<(), PasskeyError> {
        if self
            .repository
            .delete(user_id, id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
        {
            Ok(())
        } else {
            Err(PasskeyError::NotFound)
        }
    }

    async fn auth_preference(&self, user_id: UserId) -> Result<AuthPreference, PasskeyError> {
        Ok(self
            .repository
            .auth_preference(user_id)
            .await
            .map_err(|_| PasskeyError::Unavailable)?
            .unwrap_or(AuthPreference::Both))
    }

    async fn set_auth_preference(
        &self,
        user_id: UserId,
        preference: AuthPreference,
    ) -> Result<AuthPreference, PasskeyError> {
        if preference == AuthPreference::Passkey
            && self
                .repository
                .count_for_user(user_id)
                .await
                .map_err(|_| PasskeyError::Unavailable)?
                == 0
        {
            return Err(PasskeyError::InvalidInput);
        }
        self.repository
            .save_auth_preference(user_id, preference, self.now()?)
            .await
            .map_err(|_| PasskeyError::Unavailable)?;
        Ok(preference)
    }
}

/// Passkey lifecycle failure with safe API mapping.
#[derive(Clone, Copy, Debug, Eq, Error, PartialEq)]
pub enum PasskeyError {
    /// User or browser supplied invalid registration metadata.
    #[error("passkey input is invalid")]
    InvalidInput,
    /// Challenge, origin, signature, or authenticator response was rejected.
    #[error("passkey assertion was rejected")]
    Rejected,
    /// Credential identifier already exists.
    #[error("passkey credential already exists")]
    Conflict,
    /// The user reached the maximum number of passkeys.
    #[error("passkey limit reached")]
    LimitReached,
    /// Requested passkey does not exist for this user.
    #[error("passkey was not found")]
    NotFound,
    /// Service is misconfigured.
    #[error("passkey configuration is invalid")]
    InvalidConfiguration,
    /// Persistence or clock is unavailable.
    #[error("passkey service is unavailable")]
    Unavailable,
}

/// Minimal CBOR value tree sufficient for WebAuthn attestation objects.
enum Cbor {
    Int(i64),
    Bytes(Vec<u8>),
    Text(String),
    Array,
    Map(Vec<(Cbor, Cbor)>),
    Other,
}

impl Cbor {
    fn map_get<'a>(&'a self, key: &str) -> Option<&'a Cbor> {
        let Cbor::Map(entries) = self else {
            return None;
        };
        entries.iter().find_map(|(entry_key, value)| {
            matches!(entry_key, Cbor::Text(text) if text == key).then_some(value)
        })
    }

    fn map_get_int(&self, key: i64) -> Option<&Cbor> {
        let Cbor::Map(entries) = self else {
            return None;
        };
        entries.iter().find_map(|(entry_key, value)| {
            matches!(entry_key, Cbor::Int(entry) if *entry == key).then_some(value)
        })
    }
}

fn parse_cbor(bytes: &[u8]) -> Result<Cbor, PasskeyError> {
    let (value, rest) = parse_cbor_value(bytes)?;
    if !rest.is_empty() {
        return Err(PasskeyError::Rejected);
    }
    Ok(value)
}

fn parse_cbor_value(bytes: &[u8]) -> Result<(Cbor, &[u8]), PasskeyError> {
    let (major, value, head) = cbor_head(bytes)?;
    let rest = &bytes[head..];
    match major {
        0 => Ok((
            Cbor::Int(i64::try_from(value).map_err(|_| PasskeyError::Rejected)?),
            rest,
        )),
        1 => Ok((
            Cbor::Int(-1 - i64::try_from(value).map_err(|_| PasskeyError::Rejected)?),
            rest,
        )),
        2 | 3 => {
            let len = usize::try_from(value).map_err(|_| PasskeyError::Rejected)?;
            let (slice, tail) = rest.split_at_checked(len).ok_or(PasskeyError::Rejected)?;
            if major == 2 {
                Ok((Cbor::Bytes(slice.to_vec()), tail))
            } else {
                Ok((
                    Cbor::Text(
                        core::str::from_utf8(slice)
                            .map_err(|_| PasskeyError::Rejected)?
                            .to_owned(),
                    ),
                    tail,
                ))
            }
        }
        4 => {
            let len = usize::try_from(value).map_err(|_| PasskeyError::Rejected)?;
            if len > 64 {
                return Err(PasskeyError::Rejected);
            }
            let mut items = Vec::with_capacity(len);
            let mut tail = rest;
            for _ in 0..len {
                let (item, next) = parse_cbor_value(tail)?;
                items.push(item);
                tail = next;
            }
            let _ = items;
            Ok((Cbor::Array, tail))
        }
        5 => {
            let len = usize::try_from(value).map_err(|_| PasskeyError::Rejected)?;
            if len > 64 {
                return Err(PasskeyError::Rejected);
            }
            let mut entries = Vec::with_capacity(len);
            let mut tail = rest;
            for _ in 0..len {
                let (key, next) = parse_cbor_value(tail)?;
                let (item, next) = parse_cbor_value(next)?;
                entries.push((key, item));
                tail = next;
            }
            Ok((Cbor::Map(entries), tail))
        }
        7 if value == 20 || value == 21 => Ok((Cbor::Other, rest)),
        _ => Err(PasskeyError::Rejected),
    }
}

fn cbor_head(bytes: &[u8]) -> Result<(u8, u64, usize), PasskeyError> {
    let first = *bytes.first().ok_or(PasskeyError::Rejected)?;
    let major = first >> 5;
    let info = first & 0x1f;
    let (value, length) = match info {
        0..=23 => (u64::from(info), 1),
        24 => (u64::from(*bytes.get(1).ok_or(PasskeyError::Rejected)?), 2),
        25 => {
            let slice = bytes.get(1..3).ok_or(PasskeyError::Rejected)?;
            (u64::from(u16::from_be_bytes([slice[0], slice[1]])), 3)
        }
        26 => {
            let slice = bytes.get(1..5).ok_or(PasskeyError::Rejected)?;
            (
                u64::from(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]])),
                5,
            )
        }
        27 => {
            let slice = bytes.get(1..9).ok_or(PasskeyError::Rejected)?;
            (
                u64::from_be_bytes([
                    slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
                ]),
                9,
            )
        }
        _ => return Err(PasskeyError::Rejected),
    };
    Ok((major, value, length))
}

struct ParsedAuthenticatorData {
    flags: u8,
    sign_count: u32,
    credential_id: Option<Vec<u8>>,
    public_key_cose: Option<Vec<u8>>,
}

fn parse_authenticator_data(bytes: &[u8]) -> Result<ParsedAuthenticatorData, PasskeyError> {
    if bytes.len() < 37 {
        return Err(PasskeyError::Rejected);
    }
    let flags = bytes[32];
    let sign_count = u32::from_be_bytes([bytes[33], bytes[34], bytes[35], bytes[36]]);
    if flags & FLAG_ATTESTED_CREDENTIAL_DATA == 0 {
        return Ok(ParsedAuthenticatorData {
            flags,
            sign_count,
            credential_id: None,
            public_key_cose: None,
        });
    }
    let offset = 37;
    if bytes.len() < offset + 18 {
        return Err(PasskeyError::Rejected);
    }
    let id_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
    let id_start = offset + 2;
    let id_end = id_start.checked_add(id_len).ok_or(PasskeyError::Rejected)?;
    if bytes.len() < id_end {
        return Err(PasskeyError::Rejected);
    }
    let credential_id = bytes[id_start..id_end].to_vec();
    let cose = parse_cbor(&bytes[id_end..])?;
    if !matches!(cose.map_get_int(1), Some(Cbor::Int(COSE_KTY_EC2)))
        || !matches!(cose.map_get_int(3), Some(Cbor::Int(COSE_ALG_ES256)))
        || !matches!(cose.map_get_int(-1), Some(Cbor::Int(COSE_CRV_P256)))
    {
        return Err(PasskeyError::Rejected);
    }
    let (Some(Cbor::Bytes(x)), Some(Cbor::Bytes(y))) = (cose.map_get_int(-2), cose.map_get_int(-3))
    else {
        return Err(PasskeyError::Rejected);
    };
    if x.len() != 32 || y.len() != 32 {
        return Err(PasskeyError::Rejected);
    }
    let mut public_key_cose = x.clone();
    public_key_cose.extend_from_slice(y);
    Ok(ParsedAuthenticatorData {
        flags,
        sign_count,
        credential_id: Some(credential_id),
        public_key_cose: Some(public_key_cose),
    })
}

fn cose_public_key(cose: &[u8]) -> Result<Vec<u8>, PasskeyError> {
    if cose.len() != 64 {
        return Err(PasskeyError::Rejected);
    }
    let mut key = Vec::with_capacity(65);
    key.push(0x04);
    key.extend_from_slice(cose);
    Ok(key)
}

fn normalize_transports(transports: Vec<String>) -> Vec<String> {
    let mut unique = Vec::new();
    for transport in transports {
        let trimmed = transport.trim().to_ascii_lowercase();
        if matches!(
            trimmed.as_str(),
            "internal" | "usb" | "nfc" | "ble" | "hybrid"
        ) && !unique.contains(&trimmed)
        {
            unique.push(trimmed);
        }
    }
    unique
}
