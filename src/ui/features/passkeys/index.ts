export { PasskeyPanel } from "./components/PasskeyPanel";
export {
  completePasskeyLogin,
  deletePasskey,
  fetchAuthPreference,
  fetchLoginOptions,
  fetchPasskeys,
  fetchRegistrationOptions,
  registerPasskey,
  saveAuthPreference,
} from "./api/passkeysApi";
export {
  createBrowserPasskey,
  signInWithBrowserPasskey,
  useAuthPreference,
  useDeletePasskey,
  usePasskeys,
  useSaveAuthPreference,
} from "./hooks/usePasskeys";
export type {
  AuthPreference,
  Passkey,
  PasskeyAssertionPayload,
  RegisterPasskeyPayload,
} from "./types/passkeys.types";
