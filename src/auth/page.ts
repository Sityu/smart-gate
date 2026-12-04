import client from '../../dist/auth-client.txt';
import { authStyles } from './styles';
export function authPage() {
  const nonce = crypto.randomUUID();
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#15171c">
  <meta name="color-scheme" content="dark">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="smartGate">
  <meta name="apple-mobile-web-app-status-bar-style" content="black">
  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="apple-touch-icon" sizes="180x180" href="/icons/gate-180.png">
  <link rel="icon" type="image/svg+xml" href="/gate.svg">
  <title>smartGate · Sign in</title>
  <style nonce="${nonce}">${authStyles}</style>
</head>
<body>
  <div class="shell">
    <a class="brand" href="/" aria-label="smartGate home">
      <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 26V9l12-5 12 5v17M4 13h24M9 13v13m7-13v13m7-13v13M2 27h28"/></svg>
      smartGate
    </a>
    <main>
      <section class="card" aria-labelledby="heading">
        <div class="gate-illustration" aria-hidden="true">
          <svg viewBox="0 0 64 48" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <rect x="7" y="9" width="4" height="31" rx="1"/>
            <rect x="53" y="9" width="4" height="31" rx="1"/>
            <rect x="13" y="14" width="38" height="23" rx="1"/>
            <path d="M19 14v23m7-23v23m6-23v23m6-23v23m7-23v23M4 42h56"/>
            <circle cx="19" cy="40" r="1.5"/><circle cx="45" cy="40" r="1.5"/>
          </svg>
        </div>
        <h1 id="heading">Welcome back</h1>
        <p id="intro" class="intro">Sign in securely with your passkey.</p>
        <div id="name-field" class="name-field" hidden>
          <label for="display-name">Your name <span>(optional)</span></label>
          <input id="display-name" name="name" autocomplete="name" maxlength="80" placeholder="How should we call you?">
        </div>
        <button id="enroll" class="button primary" hidden>
          <span>Create passkey</span><span class="spinner" aria-hidden="true"></span>
          <svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
        </button>
        <button id="login" class="button primary">
          <span>Sign in with passkey</span><span class="spinner" aria-hidden="true"></span>
          <svg class="button-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>
        </button>
        <button id="save-name" class="button primary" hidden>Save and continue</button>
        <button id="skip-name" class="text-button" hidden>Skip for now</button>
        <p id="result" class="feedback" role="status" aria-live="polite" aria-atomic="true">You'll return to your gate after signing in.</p>
        <div class="privacy">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="4" y="8" width="12" height="9" rx="2"/><path d="M6.5 8V5a3.5 3.5 0 0 1 7 0v3"/></svg>
          Private, invite-only access
        </div>
      </section>
      <details>
        <summary>How do passkeys work?</summary>
        <p>Use your face, fingerprint, or device PIN to sign in. No password to remember. Your device chooses the available sign-in method.</p>
      </details>
      <noscript><p class="feedback">Enable JavaScript to sign in with your passkey.</p></noscript>
    </main>
  </div>
  <script nonce="${nonce}">${client}</script>
</body>
</html>`,
    {
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
      },
    },
  );
}
