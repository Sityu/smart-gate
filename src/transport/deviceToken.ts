export function validDeviceToken(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

// Standard Web Crypto verification avoids timing-sensitive string equality.
export async function tokensMatch(provided: string, expected: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(expected),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(provided),
  );
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(expected));
}
