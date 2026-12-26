CREATE TABLE management.passkey_credentials (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES management.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    credential_id BYTEA NOT NULL UNIQUE,
    public_key_cose BYTEA NOT NULL,
    sign_count BIGINT NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
    transports JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at BIGINT NOT NULL,
    last_used_at BIGINT
);

CREATE INDEX passkey_credentials_user_idx
    ON management.passkey_credentials(user_id, created_at);

CREATE TABLE management.passkey_challenges (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES management.users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
    challenge_digest BYTEA NOT NULL CHECK (octet_length(challenge_digest) = 32),
    expires_at BIGINT NOT NULL,
    created_at BIGINT NOT NULL,
    UNIQUE (user_id, purpose, challenge_digest)
);

CREATE INDEX passkey_challenges_user_idx
    ON management.passkey_challenges(user_id, purpose, expires_at);

CREATE TABLE management.user_auth_preferences (
    user_id UUID PRIMARY KEY REFERENCES management.users(id) ON DELETE CASCADE,
    preference TEXT NOT NULL CHECK (preference IN ('passkey', 'both', 'password')),
    updated_at BIGINT NOT NULL
);
