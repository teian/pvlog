-- Passkeys (WebAuthn credentials), short-lived challenges, and per-user sign-in preference.
CREATE TABLE passkey_credentials (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE CHECK (length(user_id) = 16),
    name TEXT NOT NULL,
    credential_id BLOB NOT NULL UNIQUE,
    public_key_cose BLOB NOT NULL,
    sign_count INTEGER NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
    transports_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(transports_json)),
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
) STRICT;

CREATE INDEX passkey_credentials_user_idx
    ON passkey_credentials(user_id, created_at);

CREATE TABLE passkey_challenges (
    id BLOB PRIMARY KEY CHECK (length(id) = 16),
    user_id BLOB NOT NULL REFERENCES users(id) ON DELETE CASCADE CHECK (length(user_id) = 16),
    purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
    challenge_digest BLOB NOT NULL CHECK (length(challenge_digest) = 32),
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, purpose, challenge_digest)
) STRICT;

CREATE INDEX passkey_challenges_user_idx
    ON passkey_challenges(user_id, purpose, expires_at);

CREATE TABLE user_auth_preferences (
    user_id BLOB PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE CHECK (length(user_id) = 16),
    preference TEXT NOT NULL CHECK (preference IN ('passkey', 'both', 'password')),
    updated_at INTEGER NOT NULL
) STRICT;
