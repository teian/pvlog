import { z } from "zod";

/** Serialized passkey metadata returned by the passkey endpoints. */
export const passkeySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  credentialId: z.string(),
  transports: z.array(z.string()),
  createdAtEpochMillis: z.number(),
  lastUsedAtEpochMillis: z.number().nullable(),
});

/** Sign-in preference accepted by the auth preference endpoint. */
export const authPreferenceSchema = z.object({
  preference: z.enum(["passkey", "both", "password"]),
});

/** Registered passkey metadata. */
export type Passkey = z.infer<typeof passkeySchema>;

/** Account sign-in preference. */
export type AuthPreference = z.infer<typeof authPreferenceSchema>["preference"];

/** Decoded registration payload sent to the server. */
export interface RegisterPasskeyPayload {
  name: string;
  clientDataJson: string;
  attestationObject: string;
  transports: string[];
}

/** Decoded assertion sent to the login endpoint. */
export interface PasskeyAssertionPayload {
  credentialId: string;
  clientDataJson: string;
  authenticatorData: string;
  signature: string;
}
