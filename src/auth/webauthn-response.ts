import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import { isRecord } from '../transport/ReadonlyShellyRpc';
function credential(
  value: unknown,
): value is Record<string, unknown> & { response: Record<string, unknown> } {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.rawId === 'string' &&
    value.type === 'public-key' &&
    isRecord(value.clientExtensionResults) &&
    isRecord(value.response) &&
    typeof value.response.clientDataJSON === 'string'
  );
}
export function isRegistration(
  value: unknown,
): value is RegistrationResponseJSON {
  return (
    credential(value) && typeof value.response.attestationObject === 'string'
  );
}
export function isAuthentication(
  value: unknown,
): value is AuthenticationResponseJSON {
  return (
    credential(value) &&
    typeof value.response.authenticatorData === 'string' &&
    typeof value.response.signature === 'string' &&
    typeof value.response.userHandle === 'string'
  );
}
