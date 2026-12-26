import {
  authPreferenceSchema,
  passkeySchema,
  type AuthPreference,
  type Passkey,
  type PasskeyAssertionPayload,
  type RegisterPasskeyPayload,
} from "@/features/passkeys/types/passkeys.types";
import { sessionJsonRequest } from "@/shared/api/sessionRequest";
import { z } from "zod";

/** Lists safe metadata for the signed-in user's registered passkeys. @returns Validated passkeys. */
export async function fetchPasskeys(): Promise<Passkey[]> {
  return z
    .array(passkeySchema)
    .parse(await sessionJsonRequest("/api/v1/account/passkeys"));
}

/** Requests WebAuthn registration options for the signed-in user. @returns PublicKeyCredentialCreationOptions JSON. */
export async function fetchRegistrationOptions(): Promise<unknown> {
  return sessionJsonRequest("/api/v1/account/passkeys/options", {
    method: "POST",
  });
}

/** Registers one passkey credential after browser attestation. @param payload - Encoded attestation response. @returns Validated passkey metadata. */
export async function registerPasskey(
  payload: RegisterPasskeyPayload,
): Promise<Passkey> {
  return passkeySchema.parse(
    await sessionJsonRequest("/api/v1/account/passkeys", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  );
}

/** Deletes one passkey from the signed-in account. @param id - Passkey identifier. @returns Completion after deletion. */
export async function deletePasskey(id: string): Promise<void> {
  await sessionJsonRequest(`/api/v1/account/passkeys/${id}`, {
    method: "DELETE",
  });
}

/** Reads the account sign-in preference. @returns Current preference. */
export async function fetchAuthPreference(): Promise<AuthPreference> {
  return authPreferenceSchema.parse(
    await sessionJsonRequest("/api/v1/account/auth-preference"),
  ).preference;
}

/** Persists the account sign-in preference. @param preference - Requested preference. @returns Stored preference. */
export async function saveAuthPreference(
  preference: AuthPreference,
): Promise<AuthPreference> {
  return authPreferenceSchema.parse(
    await sessionJsonRequest("/api/v1/account/auth-preference", {
      method: "PUT",
      body: JSON.stringify({ preference }),
    }),
  ).preference;
}

/** Requests passkey login options for an email address. @param email - Local account email. @returns PublicKeyCredentialRequestOptions JSON. */
export async function fetchLoginOptions(email: string): Promise<unknown> {
  return sessionJsonRequest("/api/v1/auth/passkeys/login/options", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

/** Completes passkey login and returns the refreshed session bootstrap. @param payload - Encoded assertion response. @returns Session bootstrap. */
export async function completePasskeyLogin(
  payload: PasskeyAssertionPayload,
): Promise<unknown> {
  return sessionJsonRequest("/api/v1/auth/passkeys/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
