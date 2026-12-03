import client from '../../dist/auth-client.txt';
export function authPage() {
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>smartGate sign-in</title><style nonce="${nonce}">body{font:18px system-ui;max-width:40rem;margin:3rem auto;padding:1rem;background:#f5f7f6;color:#122d23}button{font:inherit;margin:.3rem;padding:.7rem;border-radius:.5rem;border:1px solid #879d91;background:white}pre{white-space:pre-wrap;overflow-wrap:anywhere}button:disabled{opacity:.5}</style><h1>smartGate</h1><p><a href="/">Open gate control</a></p><p>Invite-only passkey sign-in. Read-only simulated gate.</p><button id="enroll" hidden>Create passkey</button><button id="login">Sign in with passkey</button><button id="status">Read mock status</button><button id="logout">Sign out</button><pre id="result" role="status">Use your invitation to create a passkey, or sign in with an existing passkey.</pre><script nonce="${nonce}">${client}</script></html>`,
    {
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      },
    },
  );
}
