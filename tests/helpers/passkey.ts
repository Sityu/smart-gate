import { isoCBOR } from '@simplewebauthn/server/helpers';
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from '@simplewebauthn/server';

const bytes = (value: string) =>
  new Uint8Array(new TextEncoder().encode(value));
const b64 = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const decode = (value: string) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  );
const join = (...parts: Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
};
const hash = async (value: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', value));

// A software authenticator with real key generation and signatures. No verifier mocks.
export async function passkey() {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  if (!('publicKey' in pair)) throw new Error('Expected key pair');
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  if (!('n' in jwk) || !('e' in jwk)) throw new Error('Expected RSA key');
  const id = crypto.getRandomValues(new Uint8Array(32));
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 3],
      [3, -257],
      [-1, decode(jwk.n!)],
      [-2, decode(jwk.e!)],
    ]),
  );
  return {
    async registration(
      challenge: string,
      origin = 'https://example.com',
      verified = true,
    ): Promise<RegistrationResponseJSON> {
      const clientDataJSON = bytes(
        JSON.stringify({
          type: 'webauthn.create',
          challenge,
          origin,
          crossOrigin: false,
        }),
      );
      const authData = join(
        await hash(bytes('example.com')),
        new Uint8Array([verified ? 0x45 : 0x41, 0, 0, 0, 0]),
        new Uint8Array(16),
        new Uint8Array([0, id.length]),
        id,
        cose,
      );
      return {
        id: b64(id),
        rawId: b64(id),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientDataJSON),
          attestationObject: b64(
            isoCBOR.encode(
              new Map<string, string | Map<string, string> | Uint8Array>([
                ['fmt', 'none'],
                ['attStmt', new Map()],
                ['authData', authData],
              ]),
            ),
          ),
          transports: ['internal'],
        },
      };
    },
    async authentication(
      challenge: string,
      userHandle: string,
      origin = 'https://example.com',
      verified = true,
      counter = 1,
    ): Promise<AuthenticationResponseJSON> {
      const clientDataJSON = bytes(
        JSON.stringify({
          type: 'webauthn.get',
          challenge,
          origin,
          crossOrigin: false,
        }),
      );
      const count = new Uint8Array(4);
      new DataView(count.buffer).setUint32(0, counter);
      const authData = join(
        await hash(bytes('example.com')),
        new Uint8Array([verified ? 5 : 1]),
        count,
      );
      const signature = new Uint8Array(
        await crypto.subtle.sign(
          'RSASSA-PKCS1-v1_5',
          pair.privateKey,
          join(authData, await hash(clientDataJSON)),
        ),
      );
      return {
        id: b64(id),
        rawId: b64(id),
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: b64(clientDataJSON),
          authenticatorData: b64(authData),
          signature: b64(signature),
          userHandle,
        },
      };
    },
  };
}
