use figment::{Figment, providers::Serialized};
use pvlog::config::{ConfigError, DatabaseBackend, Environment, RuntimeConfig};
use secrecy::ExposeSecret;
use serde_json::json;

fn config_from_json(value: serde_json::Value) -> RuntimeConfig {
    let figment = Figment::from(Serialized::defaults(value));
    RuntimeConfig::from_figment(&figment)
        .unwrap_or_else(|error| panic!("test configuration must be valid: {error}"))
}

#[test]
fn secrets_are_redacted_from_debug_output() {
    let config = config_from_json(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        }
    }));

    let debug = format!("{config:?}");

    assert!(!debug.contains("session-secret-that-is-at-least-32-bytes"));
    assert!(!debug.contains("encryption-key-that-is-at-least-32-bytes"));
    assert_eq!(
        config.security.session_secret.expose_secret(),
        "session-secret-that-is-at-least-32-bytes"
    );
}

#[test]
fn production_rejects_insecure_http_and_weak_secrets() {
    let config: RuntimeConfig = Figment::from(Serialized::defaults(json!({
        "environment": "production",
        "http": {
            "public_base_url": "http://pvlog.example",
            "secure_cookies": false
        },
        "security": {
            "session_secret": "short",
            "credential_encryption_key": "short"
        }
    })))
    .extract()
    .unwrap_or_else(|error| panic!("configuration shape must decode: {error}"));

    let issues = match config.validate() {
        Err(ConfigError::Validation(issues)) => issues,
        Ok(()) => panic!("expected validation error"),
        Err(error) => panic!("expected validation error, received: {error}"),
    };

    assert!(issues.iter().any(|issue| issue.contains("session_secret")));
    assert!(
        issues
            .iter()
            .any(|issue| issue.contains("credential_encryption_key"))
    );
    assert!(issues.iter().any(|issue| issue.contains("HTTPS")));
    assert!(issues.iter().any(|issue| issue.contains("secure_cookies")));
}

#[test]
fn production_accepts_secure_local_auth_configuration() {
    let config = config_from_json(json!({
        "environment": "production",
        "http": {
            "public_base_url": "https://pvlog.example",
            "secure_cookies": true
        },
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "auth": {
            "local": {
                "enabled": true,
                "allow_self_registration": false,
                "require_verified_email": true
            }
        }
    }));

    assert_eq!(config.environment, Environment::Production);
    assert_eq!(config.database.backend, DatabaseBackend::Sqlite);
}

#[test]
fn generic_oidc_connector_is_validated_without_vendor_fields() {
    let config = config_from_json(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "auth": {
            "local": { "enabled": false },
            "connectors": [{
                "id": "company-login",
                "display_name": "Company login",
                "protocol": "oidc",
                "enabled": true,
                "client_id": "pvlog",
                "client_secret_ref": "secret://auth/company-login",
                "issuer": "https://id.example",
                "discovery_url": "https://id.example/.well-known/openid-configuration",
                "authorization_endpoint": null,
                "token_endpoint": null,
                "userinfo_endpoint": null,
                "scopes": ["openid", "profile", "email"],
                "claims": {
                    "subject": "sub",
                    "name": "name",
                    "email": "email",
                    "email_verified": "email_verified",
                    "avatar": "picture"
                }
            }]
        }
    }));

    assert_eq!(config.auth.connectors.len(), 1);
    assert_eq!(config.auth.connectors[0].id, "company-login");
}

#[test]
fn local_password_security_parameters_are_validated() {
    let config: RuntimeConfig = Figment::from(Serialized::defaults(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "auth": {
            "local": {
                "password_minimum_length": 7,
                "password_maximum_length": 6,
                "maximum_failed_attempts": 0,
                "lockout_seconds": 0,
                "argon2_memory_kib": 4096,
                "argon2_time_cost": 0,
                "argon2_parallelism": 0
            }
        }
    })))
    .extract()
    .unwrap_or_else(|error| panic!("configuration shape must decode: {error}"));

    let issues = match config.validate() {
        Err(ConfigError::Validation(issues)) => issues,
        Ok(()) => panic!("expected password policy validation errors"),
        Err(error) => panic!("expected validation error, received: {error}"),
    };
    assert!(issues.iter().any(|issue| issue.contains("length bounds")));
    assert!(issues.iter().any(|issue| issue.contains("brute-force")));
    assert!(issues.iter().any(|issue| issue.contains("Argon2id")));
}

#[test]
fn forecasting_configuration_is_provider_neutral_and_bounded() {
    let config = config_from_json(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "forecasting": {
            "enabled": true,
            "adapter_endpoint": "https://weather-adapter.internal/v1/normalized",
            "credential_secret_ref": "secret://weather/production",
            "poll_interval_seconds": 600,
            "horizon_hours": 96,
            "maximum_stale_age_seconds": 7200,
            "worker_concurrency": 4
        }
    }));

    assert!(config.forecasting.enabled);
    assert_eq!(config.forecasting.horizon_hours, 96);
    assert_eq!(config.forecasting.worker_concurrency, 4);
    assert_eq!(config.forecasting.model_identifier, "pv-yield-v1");
}

#[test]
fn enabled_forecasting_rejects_missing_adapter_and_unbounded_policy() {
    let config: RuntimeConfig = Figment::from(Serialized::defaults(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "forecasting": {
            "enabled": true,
            "horizon_hours": 337,
            "worker_concurrency": 0,
            "working_retention_days": 0
        }
    })))
    .extract()
    .unwrap_or_else(|error| panic!("configuration shape must decode: {error}"));

    let Err(ConfigError::Validation(issues)) = config.validate() else {
        panic!("expected forecasting validation errors");
    };
    assert!(
        issues
            .iter()
            .any(|issue| issue.contains("adapter_endpoint"))
    );
    assert!(
        issues
            .iter()
            .any(|issue| issue.contains("credential_secret_ref"))
    );
    assert!(issues.iter().any(|issue| issue.contains("336 hours")));
    assert!(issues.iter().any(|issue| issue.contains("concurrency")));
}

#[test]
fn sqlite_page_cache_defaults_to_64_mib_and_is_bounded() {
    let secrets = json!({
        "session_secret": "session-secret-that-is-at-least-32-bytes",
        "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
    });
    let config = config_from_json(json!({ "security": secrets }));
    assert_eq!(config.database.sqlite.cache_size_mib, 64);
    assert_eq!(config.database.sqlite.quarantine_retention_hours, 48);

    let config = config_from_json(json!({
        "security": secrets,
        "database": { "sqlite": { "cache_size_mib": 16 } }
    }));
    assert_eq!(config.database.sqlite.cache_size_mib, 16);

    let config = config_from_json(json!({
        "security": secrets,
        "database": { "sqlite": { "quarantine_retention_hours": 0 } }
    }));
    assert_eq!(config.database.sqlite.quarantine_retention_hours, 0);

    for invalid in [0, 4_097] {
        let config: RuntimeConfig = Figment::from(Serialized::defaults(json!({
            "security": secrets,
            "database": { "sqlite": { "cache_size_mib": invalid } }
        })))
        .extract()
        .unwrap_or_else(|error| panic!("configuration shape must decode: {error}"));
        let issues = match config.validate() {
            Err(ConfigError::Validation(issues)) => issues,
            Ok(()) => panic!("expected a page cache validation error for {invalid}"),
            Err(error) => panic!("expected validation error, received: {error}"),
        };
        assert!(issues.iter().any(|issue| issue.contains("cache_size_mib")));
    }
}

#[test]
fn container_override_selects_json_logs_and_explicit_format_wins() {
    // The process environment has no `PVLOG_CONTAINER` in this test, so
    // overriding is left to explicit configuration or container markers.
    let config = config_from_json(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "logging": { "format": "text" }
    }));
    assert_eq!(
        config.logging.resolved_format(),
        pvlog::config::LogFormat::Text
    );
    let json_config = config_from_json(json!({
        "security": {
            "session_secret": "session-secret-that-is-at-least-32-bytes",
            "credential_encryption_key": "encryption-key-that-is-at-least-32-bytes"
        },
        "logging": { "format": "json" }
    }));
    assert_eq!(
        json_config.logging.resolved_format(),
        pvlog::config::LogFormat::Json
    );
}
