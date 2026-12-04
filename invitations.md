# User invitations

The live app is <https://smart-gate.access-hub.workers.dev>.
Each person needs an invitation to register their own passkey.

Run the commands below from the repository root on the administrator's Mac.
They use `AUTH_ADMIN_TOKEN` from the private `.dev.vars` file, which must match
the deployed backend. The existing administrator credential was retained during
the domain change; no credential setup or Cloudflare login is needed to generate
an invitation when this file is already configured.

## 1. Generate an invitation

Replace the example address with the intended user's email:

```bash
npm run auth:invite -- --email person@example.com
```

The command prints the path to a private file:

```text
Invitation saved privately: /path/to/smart-gate/.auth/invitation-<id>.txt
```

Open that file in your editor. It contains the recipient, expiry time, and full
invitation link. The command does **not** send an email or print the link itself.
The `.auth/` directory and `.dev.vars` are excluded from Git.

## 2. Share the link and register

Copy the full invitation URL from the file and send it privately to the intended
person. For your own account, open the link on the phone or browser where you
want to register a passkey.

The recipient opens the link, optionally enters a display name, and follows the
browser's passkey creation prompt. Successful registration signs them in.
Keep the link private: possession of it authorizes registration for that email.

Invitation links:

- Expire **24 hours** after generation; the file records the exact expiry in UTC.
- Can be redeemed **once**.
- Are replaced by a newly generated invitation for the same email, provided the
  person has not registered yet. Only the newest link remains valid.

For an expired, unused invitation, run the generation command again and share
the new file's link.

## 3. Grant gate-control permission after registration

New users can read mock-gate status but cannot operate the controls until an
administrator grants access:

```bash
npm run auth:invite -- --email person@example.com --mock-control grant
```

Despite the command's name, `--mock-control grant` updates permission; it does
not create another invitation. Run it **after** the user has registered, then
have them refresh the app. It grants the currently implemented mock-gate
controls, not access to a physical device.

To remove control permission while retaining sign-in and status access:

```bash
npm run auth:invite -- --email person@example.com --mock-control revoke
```

## Revoke all account access

```bash
npm run auth:revoke -- --email person@example.com
```

This revokes the account and removes its existing sessions and pending
invitations. It does **not** delete the account or make its email eligible for
another invitation. There is currently no self-service recovery or account
reactivation flow.

## Troubleshooting

- **The person is already registered:** use the sign-in page and their existing
  passkey. Invitation generation rejects emails already in the users table,
  including revoked accounts. Re-enrollment requires a separate administrative
  reset.
- **The control grant fails:** check the email and confirm registration has
  finished. A pending invitation is not yet a user account.
- **The invitation is invalid:** use the newest unused link, check its expiry,
  and preserve the complete URL, including the `#invite=...` fragment.
- **The administration command fails:** check connectivity, the requested
  email/options, and that the local administrator credential matches the
  backend. Do not copy credential values into chat, Git, or documentation.
- **The phone still opens the old address:** replace its bookmark or home-screen
  app with the new URL. Passkeys created for the former hostname do not work at
  the new hostname with the current authentication configuration.

## December 4, 2026 domain change

The app moved to `smart-gate.access-hub.workers.dev`. Both existing accounts,
their passkey records, sessions, and pending authentication data were removed
for fresh enrollment. Gate history and device credentials were retained.

The owner re-enrolled and gate-control permission was restored. The second
household member can be invited later using the same steps, including the control
grant after registration. No invitation links or credentials are stored in this
document.
