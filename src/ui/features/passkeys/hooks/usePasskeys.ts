import {
  completePasskeyLogin,
  deletePasskey,
  fetchAuthPreference,
  fetchLoginOptions,
  fetchPasskeys,
  fetchRegistrationOptions,
  registerPasskey,
  saveAuthPreference,
} from "@/features/passkeys/api/passkeysApi";
import type {
  Passkey,
  PasskeyAssertionPayload,
  RegisterPasskeyPayload,
} from "@/features/passkeys/types/passkeys.types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

const passkeyQueryKey = ["account", "passkeys"] as const;
const preferenceQueryKey = ["account", "auth-preference"] as const;

/** Loads registered passkeys for the signed-in user. @returns Passkey query state. */
export function usePasskeys() {
  return useQuery({
    queryKey: passkeyQueryKey,
    queryFn: fetchPasskeys,
    staleTime: 0,
    retry: false,
  });
}

/** Loads the account sign-in preference. @returns Preference query state. */
export function useAuthPreference() {
  return useQuery({
    queryKey: preferenceQueryKey,
    queryFn: fetchAuthPreference,
    staleTime: 0,
    retry: false,
  });
}

/** Persists the account sign-in preference. @returns Preference mutation state. */
export function useSaveAuthPreference() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: saveAuthPreference,
    onSuccess: (preference) => {
      queryClient.setQueryData(preferenceQueryKey, preference);
    },
  });
}

/** Deletes one passkey and refreshes the list. @returns Deletion mutation state. */
export function useDeletePasskey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deletePasskey,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: passkeyQueryKey });
    },
  });
}

function base64url(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

function fromBase64url(value: string): ArrayBuffer {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

/** Creates a passkey through the browser WebAuthn API. @param name - User-visible device name. @returns Registered passkey metadata. */
export async function createBrowserPasskey(name: string): Promise<Passkey> {
  if (typeof window === "undefined" || !("PublicKeyCredential" in window))
    throw new Error("passkey_unsupported");
  const options = (await fetchRegistrationOptions()) as {
    challenge: string;
    user: { id: string; name: string; displayName: string };
    excludeCredentials?: { id: string; type: "public-key" }[];
    pubKeyCredParams: { alg: number; type: "public-key" }[];
    rp: { id?: string; name: string };
    timeout?: number;
    attestation?: AttestationConveyancePreference;
    authenticatorSelection?: AuthenticatorSelectionCriteria;
  };
  const publicKey: PublicKeyCredentialCreationOptions = {
    challenge: fromBase64url(options.challenge),
    rp: {
      name: options.rp.name,
      ...(options.rp.id ? { id: options.rp.id } : {}),
    },
    user: {
      id: fromBase64url(options.user.id),
      name: options.user.name,
      displayName: options.user.displayName,
    },
    pubKeyCredParams: options.pubKeyCredParams,
    attestation: options.attestation ?? "none",
    ...(options.timeout ? { timeout: options.timeout } : {}),
    ...(options.authenticatorSelection
      ? { authenticatorSelection: options.authenticatorSelection }
      : {}),
    ...(options.excludeCredentials
      ? {
          excludeCredentials: options.excludeCredentials.map((entry) => ({
            type: "public-key",
            id: fromBase64url(entry.id),
          })),
        }
      : {}),
  };
  const credential = await navigator.credentials.create({ publicKey });
  if (!credential || !(credential instanceof PublicKeyCredential))
    throw new Error("passkey_rejected");
  const response = credential.response;
  if (!(response instanceof AuthenticatorAttestationResponse))
    throw new Error("passkey_rejected");
  const payload: RegisterPasskeyPayload = {
    name,
    clientDataJson: base64url(response.clientDataJSON),
    attestationObject: base64url(response.attestationObject),
    transports:
      typeof response.getTransports === "function"
        ? response.getTransports()
        : [],
  };
  return registerPasskey(payload);
}

/** Authenticates with a passkey through the browser WebAuthn API. @param email - Local account email. @returns Session bootstrap response. */
export async function signInWithBrowserPasskey(
  email: string,
): Promise<unknown> {
  if (typeof window === "undefined" || !("PublicKeyCredential" in window))
    throw new Error("passkey_unsupported");
  const options = (await fetchLoginOptions(email)) as {
    challenge: string;
    rpId?: string;
    allowCredentials?: { id: string; type: "public-key" }[];
    timeout?: number;
    userVerification?: UserVerificationRequirement;
  };
  const publicKey: PublicKeyCredentialRequestOptions = {
    challenge: fromBase64url(options.challenge),
    ...(options.rpId ? { rpId: options.rpId } : {}),
    ...(options.timeout ? { timeout: options.timeout } : {}),
    userVerification: options.userVerification ?? "preferred",
    ...(options.allowCredentials
      ? {
          allowCredentials: options.allowCredentials.map((entry) => ({
            type: "public-key",
            id: fromBase64url(entry.id),
          })),
        }
      : {}),
  };
  const credential = await navigator.credentials.get({ publicKey });
  if (!credential || !(credential instanceof PublicKeyCredential))
    throw new Error("passkey_rejected");
  const response = credential.response;
  if (!(response instanceof AuthenticatorAssertionResponse))
    throw new Error("passkey_rejected");
  const payload: PasskeyAssertionPayload = {
    credentialId: base64url(credential.rawId),
    clientDataJson: base64url(response.clientDataJSON),
    authenticatorData: base64url(response.authenticatorData),
    signature: base64url(response.signature),
  };
  return completePasskeyLogin(payload);
}
